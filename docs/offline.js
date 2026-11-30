/* Modo sin internet.
 * - Lo que se captura sin conexión se guarda en una fila (en el teléfono) y se aplica de inmediato a los datos locales.
 * - Al volver la conexión, la fila se envía en orden. Las actividades y exámenes creados sin conexión llevan un id
 *   temporal ("tmp…") que se cambia por el id real cuando el servidor responde.
 */
(function (root) {
  'use strict';

  /** Acciones que se pueden hacer sin internet (las del día a día). */
  var ACCIONES = ['saveAttendance', 'setDaySinClase', 'saveActivity', 'saveEntregas', 'deleteActivity',
    'saveExam', 'deleteExam', 'saveDisciplina', 'savePuntos', 'saveCarga'];

  function puedeSinInternet(action) { return ACCIONES.indexOf(action) >= 0; }

  function tmpId(prefijo) { return 'tmp' + prefijo + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function esTmp(id) { return typeof id === 'string' && id.indexOf('tmp') === 0; }
  function copia(o) { return JSON.parse(JSON.stringify(o)); }
  function vacio(v) { return v === null || v === '' || v === undefined; }

  /**
   * Aplica un cambio a los datos del grupo (mismo formato que getGroupData), igual que lo haría el servidor.
   * item: { action, payload, tempId? }. Modifica `d` y lo devuelve.
   */
  function aplicar(d, item) {
    var p = item.payload || {};
    switch (item.action) {
      case 'saveAttendance':
        d.asistencia = d.asistencia.filter(function (r) { return r[0] !== p.fecha; })
          .concat((p.registros || []).map(function (x) { return [p.fecha, x.alumnoId, x.estado]; }));
        d.diasSinClase = d.diasSinClase.filter(function (x) { return x.fecha !== p.fecha; });
        break;
      case 'setDaySinClase':
        d.diasSinClase = d.diasSinClase.filter(function (x) { return x.fecha !== p.fecha; });
        if (p.motivo) {
          d.diasSinClase.push({ fecha: p.fecha, motivo: String(p.motivo).slice(0, 120) });
          d.asistencia = d.asistencia.filter(function (r) { return r[0] !== p.fecha; });
        }
        break;
      case 'saveActivity': {
        var a = p.actividad || {};
        var id = a.id || item.tempId;
        var act = d.actividades.filter(function (x) { return x.id === id; })[0];
        if (!act) { act = { id: id }; d.actividades.push(act); }
        act.campo = a.campo; act.fecha = a.fecha; act.titulo = String(a.titulo || '').slice(0, 120);
        if (p.registros) reemplazarEntregas(d, id, p.registros);
        break;
      }
      case 'saveEntregas':
        reemplazarEntregas(d, p.actividadId, p.registros || []);
        break;
      case 'deleteActivity':
        d.actividades = d.actividades.filter(function (x) { return x.id !== p.actividadId; });
        d.entregas = d.entregas.filter(function (e) { return e[0] !== p.actividadId; });
        break;
      case 'saveExam': {
        var x = p.examen || {};
        var ex = d.examenes.filter(function (e) {
          return e.tipo === x.tipo && e.campo === x.campo && (x.tipo === 'diagnostico' || e.periodoId === x.periodoId);
        })[0];
        if (!ex) { ex = { id: item.tempId, tipo: x.tipo, campo: x.campo }; d.examenes.push(ex); }
        ex.periodoId = x.tipo === 'diagnostico' ? '' : x.periodoId;
        ex.reactivos = Number(x.reactivos);
        d.resultados = d.resultados.filter(function (r) { return r[0] !== ex.id; })
          .concat((p.resultados || []).map(function (r) { return [ex.id, r.alumnoId, vacio(r.aciertos) ? null : Number(r.aciertos)]; }));
        break;
      }
      case 'deleteExam':
        d.examenes = d.examenes.filter(function (e) { return e.id !== p.examenId; });
        d.resultados = d.resultados.filter(function (r) { return r[0] !== p.examenId; });
        break;
      case 'saveDisciplina':
        d.disciplina = d.disciplina.filter(function (r) { return r[0] !== p.periodoId; })
          .concat((p.registros || []).filter(function (r) { return !vacio(r.puntos); }).map(function (r) { return [p.periodoId, r.alumnoId, Number(r.puntos)]; }));
        break;
      case 'savePuntos': {
        var materia = p.materia || '';
        d.puntos = (d.puntos || []).filter(function (r) { return !(r[0] === p.periodoId && r[1] === p.concepto && r[2] === materia); })
          .concat((p.registros || []).filter(function (r) { return !vacio(r.valor); }).map(function (r) { return [p.periodoId, p.concepto, materia, r.alumnoId, Number(r.valor)]; }));
        break;
      }
      case 'saveCarga': {
        d.carga = d.carga.filter(function (r) { return !(r[0] === p.periodoId && r[1] === p.concepto); });
        var total = Number(p.total) || 0;
        if (total > 0) {
          d.carga.push([p.periodoId, p.concepto, 'TOTAL', total]);
          (p.registros || []).forEach(function (r) { if (!vacio(r.valor)) d.carga.push([p.periodoId, p.concepto, r.alumnoId, Number(r.valor)]); });
        }
        break;
      }
    }
    return d;
  }

  function reemplazarEntregas(d, actividadId, registros) {
    d.entregas = d.entregas.filter(function (e) { return e[0] !== actividadId; })
      .concat(registros.map(function (r) { return [actividadId, r.alumnoId, Number(r.valor)]; }));
  }

  /** Crea el registro para la fila. Las altas nuevas reciben un id temporal. */
  function nuevoItem(action, payload, usuarioId) {
    var item = { id: tmpId('Q'), action: action, payload: copia(payload || {}), grupoId: (payload || {}).grupoId, usuarioId: usuarioId, creado: new Date().toISOString() };
    if (action === 'saveActivity' && !(payload.actividad && payload.actividad.id)) item.tempId = tmpId('A');
    if (action === 'saveExam') item.tempId = tmpId('E');
    return item;
  }

  /** Lo que el servidor devolvería, para que la pantalla siga igual que con internet. */
  function respuestaLocal(item) {
    if (item.action === 'saveActivity') { var a = item.payload.actividad || {}; return { id: a.id || item.tempId, campo: a.campo, fecha: a.fecha, titulo: a.titulo, sinInternet: true }; }
    if (item.action === 'saveExam') return { id: item.tempId, sinInternet: true };
    return { sinInternet: true };
  }

  /** Cambia ids temporales por los reales en un payload antes de enviarlo. */
  function traducir(payload, mapa) {
    var p = copia(payload);
    var t = function (id) { return mapa[id] || id; };
    if (p.actividadId) p.actividadId = t(p.actividadId);
    if (p.examenId) p.examenId = t(p.examenId);
    if (p.actividad && p.actividad.id) p.actividad.id = t(p.actividad.id);
    return p;
  }

  /** Vuelve a aplicar lo pendiente sobre datos recién traídos del servidor (que aún no lo incluyen). */
  function reaplicar(data, fila, grupoId, mapa) {
    var d = copia(data);
    fila.filter(function (it) { return it.grupoId === grupoId && !it.error; }).forEach(function (it) {
      aplicar(d, { action: it.action, tempId: it.tempId, payload: traducir(it.payload, mapa || {}) });
    });
    return d;
  }

  /**
   * Envía la fila en orden. enviar(action, payload) → Promise con la respuesta del servidor.
   * Si falla la red, se detiene y deja el resto para después. Si el servidor rechaza un cambio,
   * se marca con su error y se sigue con los demás.
   * Devuelve { enviados, errores, pendientes, sinRed, auth }.
   */
  function sincronizar(fila, enviar, mapa) {
    mapa = mapa || {};
    var res = { enviados: 0, errores: 0, sinRed: false, auth: false };
    var i = 0;
    function siguiente() {
      while (i < fila.length && fila[i].error) i++;
      if (i >= fila.length) return Promise.resolve();
      var it = fila[i];
      return enviar(it.action, traducir(it.payload, mapa)).then(function (r) {
        if (it.tempId && r && r.id) mapa[it.tempId] = r.id;
        fila.splice(i, 1);
        res.enviados++;
        return siguiente();
      }, function (e) {
        if (e && e.red) { res.sinRed = true; return; }
        if (e && e.auth) { res.auth = true; return; }
        it.error = (e && e.message) || 'Error';
        res.errores++;
        i++;
        return siguiente();
      });
    }
    return siguiente().then(function () { res.pendientes = fila.length; res.mapa = mapa; return res; });
  }

  /** Texto corto para mostrar un cambio pendiente. */
  function describir(it) {
    var p = it.payload || {};
    switch (it.action) {
      case 'saveAttendance': return 'Asistencia del ' + p.fecha;
      case 'setDaySinClase': return (p.motivo ? 'Día sin clase ' : 'Quitar “sin clase” ') + p.fecha;
      case 'saveActivity': return 'Actividad “' + ((p.actividad || {}).titulo || '') + '”';
      case 'saveEntregas': return 'Entregas de una actividad';
      case 'deleteActivity': return 'Eliminar actividad';
      case 'saveExam': return 'Examen ' + ((p.examen || {}).tipo === 'diagnostico' ? 'diagnóstico' : 'trimestral') + ' de ' + (p.examen || {}).campo;
      case 'deleteExam': return 'Eliminar examen';
      case 'saveDisciplina': return 'Disciplina';
      case 'savePuntos': return 'Puntos de un concepto';
      case 'saveCarga': return 'Totales de la libreta';
    }
    return it.action;
  }

  var api = { ACCIONES: ACCIONES, puedeSinInternet: puedeSinInternet, aplicar: aplicar, nuevoItem: nuevoItem, respuestaLocal: respuestaLocal,
    traducir: traducir, reaplicar: reaplicar, sincronizar: sincronizar, describir: describir, esTmp: esTmp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Offline = api;
})(this);
