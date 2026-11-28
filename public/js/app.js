const vista = document.getElementById('vista');
const estadoRed = document.getElementById('estado-red');
const toast = document.getElementById('toast');

let tareas = [];
let pendientes = new Set();
let fotoBorrador = null;

function escapar(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function generarId() {
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function mostrarMensaje(texto) {
  toast.textContent = texto;
  toast.classList.add('visible');
  clearTimeout(mostrarMensaje.timer);
  mostrarMensaje.timer = setTimeout(() => toast.classList.remove('visible'), 2500);
}

function ordenar(lista) {
  return lista.sort((a, b) => b.fecha - a.fecha);
}

function cargarLocal() {
  return Promise.all([leerTodos('tareas'), leerTodos('sync-tareas')]).then(([locales, cola]) => {
    tareas = ordenar(locales);
    pendientes = new Set(cola.map((op) => op.id));
    renderizar();
  });
}

function cargarRemoto() {
  if (!navigator.onLine) return Promise.resolve();
  return fetch(urlFirebase(), { cache: 'no-store' })
    .then((resp) => {
      if (!resp.ok) throw new Error('Firebase HTTP ' + resp.status);
      return resp.json();
    })
    .then((datos) => Promise.all([datos || {}, leerTodos('sync-tareas')]))
    .then(([datos, cola]) => {
      const mapa = new Map(Object.keys(datos).map((id) => [id, Object.assign({}, datos[id], { id })]));
      cola.forEach((op) => {
        if (op.tipo === 'borrar') mapa.delete(op.id);
        else mapa.set(op.id, op.tarea);
      });
      const lista = Array.from(mapa.values());
      return limpiarAlmacen('tareas')
        .then(() => Promise.all(lista.map((t) => guardarDato('tareas', t))));
    })
    .then(cargarLocal)
    .catch((error) => console.warn('Usando datos locales:', error.message));
}

function registrarSyncEnSegundoPlano() {
  if (!('serviceWorker' in navigator)) return Promise.resolve();
  return navigator.serviceWorker.ready
    .then((reg) => (reg.sync ? reg.sync.register('sync-tareas') : null))
    .catch(() => null);
}

let sincronizando = null;
function intentarSincronizar() {
  if (!navigator.onLine) return registrarSyncEnSegundoPlano();
  if (sincronizando) return sincronizando;
  sincronizando = sincronizarCola()
    .then((enviadas) => {
      if (enviadas > 0) {
        mostrarMensaje(enviadas + ' cambio(s) sincronizado(s) con Firebase');
        notificar('Tareas sincronizadas', enviadas + ' cambio(s) enviados a la nube.');
      }
      return cargarRemoto();
    })
    .catch((error) => {
      console.warn('Sincronización pendiente:', error.message);
      return registrarSyncEnSegundoPlano();
    })
    .finally(() => { sincronizando = null; cargarLocal(); });
  return sincronizando;
}

function encolar(tipo, tarea) {
  const op = { id: tarea.id, tipo, tarea: tipo === 'borrar' ? null : tarea, fecha: Date.now() };
  return guardarDato('sync-tareas', op).then(() => {
    pendientes.add(tarea.id);
    intentarSincronizar();
    return cargarLocal();
  });
}

function agregarTarea(texto, foto) {
  const tarea = { id: generarId(), texto, hecha: false, foto: foto || null, fecha: Date.now() };
  return guardarDato('tareas', tarea)
    .then(() => encolar('guardar', tarea))
    .then(() => {
      vibrar();
      const msg = navigator.onLine ? 'Tarea guardada' : 'Tarea guardada sin conexión, se enviará después';
      mostrarMensaje(msg);
      notificar('Nueva tarea', texto);
    });
}

function alternarTarea(id) {
  const tarea = tareas.find((t) => t.id === id);
  if (!tarea) return;
  const actualizada = Object.assign({}, tarea, { hecha: !tarea.hecha });
  guardarDato('tareas', actualizada).then(() => encolar('guardar', actualizada));
}

function eliminarTarea(id) {
  borrarDato('tareas', id).then(() => encolar('borrar', { id }));
}

function vistaInicio() {
  const total = tareas.length;
  const faltan = tareas.filter((t) => !t.hecha).length;
  const items = tareas.map((t) => `
    <li class="${t.hecha ? 'hecha' : ''}" data-id="${t.id}">
      <input type="checkbox" class="check" ${t.hecha ? 'checked' : ''}>
      ${t.foto ? `<img class="miniatura" src="${t.foto}" alt="Foto de la tarea">` : ''}
      <div class="info">
        <span class="texto">${escapar(t.texto)}</span>
        <small class="estado ${pendientes.has(t.id) ? 'pendiente' : 'nube'}">${pendientes.has(t.id) ? 'Pendiente de sincronizar' : 'Guardada en la nube'}</small>
      </div>
      <button class="borrar" title="Eliminar">✕</button>
    </li>`).join('');
  return `
    <section class="pantalla">
      <h2>Mis tareas</h2>
      <a class="boton" href="#/nueva">Agregar tarea</a>
      ${total ? `<ul id="lista" class="lista">${items}</ul>` : '<p class="vacio">No hay tareas todavía.</p>'}
      <p class="contador">${faltan} pendiente(s) de ${total}</p>
    </section>`;
}

function vistaNueva() {
  return `
    <section class="pantalla">
      <h2>Nueva tarea</h2>
      <form id="form-tarea" class="form">
        <input id="input-tarea" type="text" placeholder="Escribe una tarea..." autocomplete="off" required>
        <button type="submit">Guardar</button>
      </form>
      <div class="camara">
        <h3>Foto (opcional)</h3>
        <video id="video" playsinline muted hidden></video>
        <img id="preview" class="preview" alt="Vista previa" ${fotoBorrador ? `src="${fotoBorrador}"` : 'hidden'}>
        <div class="acciones">
          <button type="button" id="btn-camara">Abrir cámara</button>
          <button type="button" id="btn-capturar" hidden>Tomar foto</button>
          <button type="button" id="btn-quitar" ${fotoBorrador ? '' : 'hidden'}>Quitar foto</button>
          <label class="archivo">Elegir imagen<input type="file" id="input-archivo" accept="image/*" capture="environment" hidden></label>
        </div>
      </div>
    </section>`;
}

function vistaAcerca() {
  const sw = navigator.serviceWorker && navigator.serviceWorker.controller ? 'Activo' : 'No activo';
  return `
    <section class="pantalla">
      <h2>Acerca de la app</h2>
      <p>PWA de tareas hecha con HTML, CSS y JavaScript sin frameworks. Guarda los datos en IndexedDB (local), los sincroniza con Firebase Realtime Database (remoto) y funciona sin conexión gracias al Service Worker.</p>
      <table class="tabla">
        <tr><th>Service Worker</th><td>${sw}</td></tr>
        <tr><th>Conexión</th><td>${navigator.onLine ? 'En línea' : 'Sin conexión'}</td></tr>
        <tr><th>Tareas locales (IndexedDB)</th><td>${tareas.length}</td></tr>
        <tr><th>Cambios pendientes</th><td>${pendientes.size}</td></tr>
        <tr><th>Notificaciones</th><td id="permiso">${estadoNotificaciones()}</td></tr>
        <tr><th>Cámara</th><td>${camaraDisponible() ? 'Disponible' : 'No disponible'}</td></tr>
        <tr><th>Base de datos remota</th><td class="url">${escapar(FIREBASE_URL)}</td></tr>
      </table>
      <div class="acciones">
        <button type="button" id="btn-notif">Activar notificaciones</button>
        <button type="button" id="btn-probar">Probar notificación</button>
        <button type="button" id="btn-sync">Sincronizar ahora</button>
      </div>
    </section>`;
}

const rutas = { '/': vistaInicio, '/nueva': vistaNueva, '/acerca': vistaAcerca };

function rutaActual() {
  const ruta = location.hash.replace('#', '') || '/';
  return rutas[ruta] ? ruta : '/';
}

function renderizar() {
  const ruta = rutaActual();
  if (ruta === '/nueva' && document.getElementById('form-tarea')) return;
  vista.innerHTML = rutas[ruta]();
  document.querySelectorAll('.menu a').forEach((a) => a.classList.toggle('activo', a.dataset.ruta === ruta));
  if (ruta === '/') eventosInicio();
  if (ruta === '/nueva') eventosNueva();
  if (ruta === '/acerca') eventosAcerca();
}

function eventosInicio() {
  const lista = document.getElementById('lista');
  if (!lista) return;
  lista.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    if (e.target.classList.contains('check')) alternarTarea(li.dataset.id);
    if (e.target.classList.contains('borrar')) eliminarTarea(li.dataset.id);
  });
}

function eventosNueva() {
  const form = document.getElementById('form-tarea');
  const input = document.getElementById('input-tarea');
  const video = document.getElementById('video');
  const preview = document.getElementById('preview');
  const btnCamara = document.getElementById('btn-camara');
  const btnCapturar = document.getElementById('btn-capturar');
  const btnQuitar = document.getElementById('btn-quitar');
  const inputArchivo = document.getElementById('input-archivo');

  function mostrarFoto(foto) {
    fotoBorrador = foto;
    preview.src = foto;
    preview.hidden = false;
    video.hidden = true;
    btnCapturar.hidden = true;
    btnCamara.hidden = false;
    btnQuitar.hidden = false;
  }

  btnCamara.hidden = !camaraDisponible();
  input.focus();

  btnCamara.addEventListener('click', () => {
    video.hidden = false;
    preview.hidden = true;
    encenderCamara(video)
      .then(() => { btnCapturar.hidden = false; btnCamara.hidden = true; })
      .catch((err) => { video.hidden = true; mostrarMensaje('No se pudo abrir la cámara: ' + err.name); });
  });

  btnCapturar.addEventListener('click', () => mostrarFoto(capturarFoto(video)));

  btnQuitar.addEventListener('click', () => {
    fotoBorrador = null;
    preview.hidden = true;
    btnQuitar.hidden = true;
  });

  inputArchivo.addEventListener('change', () => {
    if (inputArchivo.files[0]) fotoDesdeArchivo(inputArchivo.files[0]).then(mostrarFoto);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const texto = input.value.trim();
    if (!texto) return;
    apagarCamara();
    agregarTarea(texto, fotoBorrador).then(() => {
      fotoBorrador = null;
      location.hash = '#/';
    });
  });
}

function eventosAcerca() {
  document.getElementById('btn-notif').addEventListener('click', () => {
    pedirPermisoNotificaciones().then((permiso) => {
      document.getElementById('permiso').textContent = permiso;
    });
  });
  document.getElementById('btn-probar').addEventListener('click', () => {
    if (estadoNotificaciones() !== 'granted') return mostrarMensaje('Primero activa las notificaciones');
    notificar('Prueba de notificación', 'Las notificaciones de firstpwa funcionan.');
  });
  document.getElementById('btn-sync').addEventListener('click', () => {
    intentarSincronizar().then(() => mostrarMensaje(navigator.onLine ? 'Sincronización terminada' : 'Sin conexión: se sincronizará al volver'));
  });
}

function actualizarRed() {
  const online = navigator.onLine;
  estadoRed.textContent = online ? 'En línea' : 'Sin conexión';
  estadoRed.classList.toggle('offline', !online);
}

window.addEventListener('hashchange', () => { apagarCamara(); renderizar(); });
window.addEventListener('online', () => { actualizarRed(); mostrarMensaje('Conexión recuperada'); intentarSincronizar(); });
window.addEventListener('offline', () => { actualizarRed(); mostrarMensaje('Sin conexión: trabajando con datos locales'); });

actualizarRed();
cargarLocal().then(() => intentarSincronizar());

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then((reg) => console.log('Service Worker registrado. Scope:', reg.scope))
      .catch((err) => console.error('Error al registrar el SW:', err));
  });
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.tipo === 'sync-completo') cargarLocal().then(cargarRemoto);
  });
}

let eventoInstalacion = null;
const btnInstalar = document.getElementById('btn-instalar');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  eventoInstalacion = e;
  btnInstalar.style.display = 'block';
});
btnInstalar.addEventListener('click', async () => {
  if (!eventoInstalacion) return;
  eventoInstalacion.prompt();
  await eventoInstalacion.userChoice;
  eventoInstalacion = null;
  btnInstalar.style.display = 'none';
});
