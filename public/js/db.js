const DB_NOMBRE = 'firstpwa-db';
const DB_VERSION = 1;

function abrirDB() {
  return new Promise((resolve, reject) => {
    const peticion = indexedDB.open(DB_NOMBRE, DB_VERSION);
    peticion.onupgradeneeded = () => {
      const db = peticion.result;
      if (!db.objectStoreNames.contains('tareas')) {
        db.createObjectStore('tareas', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('sync-tareas')) {
        db.createObjectStore('sync-tareas', { keyPath: 'id' });
      }
    };
    peticion.onsuccess = () => resolve(peticion.result);
    peticion.onerror = () => reject(peticion.error);
  });
}

function transaccion(almacen, modo, accion) {
  return abrirDB().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(almacen, modo);
    const store = tx.objectStore(almacen);
    const resultado = accion(store);
    tx.oncomplete = () => resolve(resultado && 'result' in resultado ? resultado.result : undefined);
    tx.onerror = () => reject(tx.error);
  }));
}

function guardarDato(almacen, dato) {
  return transaccion(almacen, 'readwrite', (store) => store.put(dato));
}

function leerTodos(almacen) {
  return transaccion(almacen, 'readonly', (store) => store.getAll());
}

function borrarDato(almacen, id) {
  return transaccion(almacen, 'readwrite', (store) => store.delete(id));
}

function limpiarAlmacen(almacen) {
  return transaccion(almacen, 'readwrite', (store) => store.clear());
}

function urlFirebase(id) {
  const base = FIREBASE_URL.replace(/\/$/, '') + '/' + COLECCION;
  return id ? base + '/' + encodeURIComponent(id) + '.json' : base + '.json';
}

function enviarOperacion(op) {
  const opciones = op.tipo === 'borrar'
    ? { method: 'DELETE' }
    : {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.tarea)
      };
  return fetch(urlFirebase(op.id), opciones).then((resp) => {
    if (!resp.ok) throw new Error('Firebase HTTP ' + resp.status);
    return resp.json();
  });
}

function sincronizarCola() {
  return leerTodos('sync-tareas').then((pendientes) => {
    let enviadas = 0;
    return pendientes
      .sort((a, b) => a.fecha - b.fecha)
      .reduce((cadena, op) => cadena
        .then(() => enviarOperacion(op))
        .then(() => borrarDato('sync-tareas', op.id))
        .then(() => { enviadas++; }), Promise.resolve())
      .then(() => enviadas);
  });
}
