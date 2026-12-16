self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('WarungKu',{body:e.data.json().body})))
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.openWindow('/'))})
