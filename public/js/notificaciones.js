function notificacionesSoportadas() {
  return 'Notification' in window && 'serviceWorker' in navigator;
}

function estadoNotificaciones() {
  return notificacionesSoportadas() ? Notification.permission : 'no soportadas';
}

function pedirPermisoNotificaciones() {
  if (!notificacionesSoportadas()) return Promise.resolve('no soportadas');
  return Notification.requestPermission().then((permiso) => {
    if (permiso === 'granted') {
      notificar('Notificaciones activadas', 'Te avisaremos cuando guardes o sincronices tareas.');
    }
    return permiso;
  });
}

function notificar(titulo, cuerpo) {
  if (!notificacionesSoportadas() || Notification.permission !== 'granted') return;
  navigator.serviceWorker.ready.then((reg) => {
    reg.showNotification(titulo, {
      body: cuerpo,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      vibrate: [100, 50, 100],
      tag: 'firstpwa',
      renotify: true,
      data: { url: '/#/' }
    });
  });
}

function vibrar() {
  if ('vibrate' in navigator) navigator.vibrate(80);
}
