// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Injectable, signal, effect } from '@angular/core';

// Diccionario a nivel de módulo para no reconstruirlo en cada llamada a t().
// `TranslationKey` deriva de sus propias claves: un typo en `lang.t('clave.inexistente')`
// es un error de compilación en vez de devolver silenciosamente la clave cruda en runtime.
const TRANSLATIONS = {
  'app.title': { es: 'Azkin', en: 'Azkin' },
  'nav.dashboard': { es: 'Dashboard', en: 'Dashboard' },
  'nav.security': { es: 'Seguridad', en: 'Security' },
  'nav.settings': { es: 'Configuración', en: 'Settings' },
  'nav.logout': { es: 'Salir', en: 'Logout' },
  'sidebar.newMonitor': { es: 'Añadir Nuevo Monitor', en: 'Add New Monitor' },
  'sidebar.groups': { es: 'Grupos', en: 'Groups' },
  'sidebar.allMonitors': { es: 'Todos los Monitores', en: 'All Monitors' },
  'stats.latencyActual': { es: 'Latencia Actual', en: 'Current Latency' },
  'stats.latencyAvg': { es: 'Latencia Promedio', en: 'Average Latency' },
  'stats.uptime': { es: 'Uptime 24h', en: 'Uptime 24h' },
  'stats.lastChecked': { es: 'Último Chequeo', en: 'Last Checked' },
  'stats.never': { es: 'Nunca', en: 'Never' },
  'stats.dias': { es: 'días', en: 'days' },
  'stats.checking': { es: 'Verificando...', en: 'Checking...' },
  'stats.querying': { es: 'Consultando...', en: 'Querying...' },
  'stats.noAvailable': { es: 'No disponible', en: 'Not available' },
  'stats.history': {
    es: 'Historial de Disponibilidad (Últimos 30 chequeos)',
    en: 'Availability History (Last 30 checks)',
  },
  'stats.operational': { es: 'Operativo', en: 'Operational' },
  'dashboard.active': { es: 'Activos', en: 'Active' },
  'dashboard.down': { es: 'Caídos', en: 'Down' },
  'dashboard.pending': { es: 'Verificando', en: 'Checking' },
  'dashboard.paused': { es: 'Pausado', en: 'Paused' },
  'dashboard.funcional': { es: 'Funcional', en: 'Operational' },
  'dashboard.monitorsTitle': { es: 'Monitores de Red', en: 'Network Monitors' },
  // Claves de la pantalla de Configuración (Settings)
  'settings.title': { es: 'Configuración', en: 'Settings' },
  'settings.subtitle': {
    es: 'Administra tus canales de alerta, usuarios secundarios, seguridad y copias de seguridad.',
    en: 'Manage your alert channels, secondary users, security and backups.',
  },
  'settings.backToDashboard': { es: 'Volver al Dashboard', en: 'Back to Dashboard' },
  'settings.tabAlerts': { es: 'Canales de Alerta', en: 'Alert Channels' },
  'settings.tabViewers': { es: 'Viewers / Usuarios', en: 'Viewers / Users' },
  'settings.tabProfile': { es: 'Mi Perfil', en: 'My Profile' },
  'settings.tabBackups': { es: 'Respaldos', en: 'Backups' },
  // Formulario de Canales de Alerta
  'settings.alerts.newChannel': { es: 'Nuevo Canal de Alerta', en: 'New Alert Channel' },
  'settings.alerts.editChannel': { es: 'Editar Canal', en: 'Edit Channel' },
  'settings.alerts.channelDesc': {
    es: 'Define dónde enviar las notificaciones en caso de eventos.',
    en: 'Define where to send notifications for events.',
  },
  'settings.alerts.name': { es: 'Nombre Identificador', en: 'Channel Name' },
  'settings.alerts.type': { es: 'Tipo de Servicio', en: 'Service Type' },
  'settings.alerts.cancel': { es: 'Cancelar', en: 'Cancel' },
  'settings.alerts.save': { es: 'Crear Canal', en: 'Create Channel' },
  'settings.alerts.update': { es: 'Actualizar', en: 'Update' },
  'settings.alerts.activeChannels': { es: 'Canales Activos', en: 'Active Channels' },
  'settings.alerts.configured': { es: 'configurados', en: 'configured' },
  'settings.alerts.noChannels': {
    es: 'No hay canales de alerta configurados aún.',
    en: 'No alert channels configured yet.',
  },
  'settings.alerts.testChannel': { es: 'Probar Canal', en: 'Test Channel' },
  'settings.alerts.edit': { es: 'Editar', en: 'Edit' },
  'settings.alerts.delete': { es: 'Eliminar', en: 'Delete' },
  'settings.alerts.recipientEmail': { es: 'Dirección Destinatario', en: 'Recipient Email' },
  'settings.alerts.smtpServer': { es: 'Servidor SMTP', en: 'SMTP Server' },
  'settings.alerts.smtpHost': { es: 'Host SMTP', en: 'SMTP Host' },
  'settings.alerts.smtpPort': { es: 'Puerto', en: 'Port' },
  'settings.alerts.smtpUser': { es: 'Usuario SMTP', en: 'SMTP User' },
  'settings.alerts.smtpPass': { es: 'Contraseña SMTP', en: 'SMTP Password' },
  'settings.alerts.smtpFrom': { es: 'Remitente (From)', en: 'Sender (From)' },
  'settings.alerts.scope': { es: 'Alcance de alertas', en: 'Alert scope' },
  'settings.alerts.scopeAll': { es: 'Todas las alertas', en: 'All alerts' },
  'settings.alerts.scopeSelected': { es: 'Solo seleccionadas', en: 'Selected only' },
  'settings.alerts.scopeNone': { es: 'Ninguno', en: 'None' },
  'settings.alerts.smtpUseApp': {
    es: 'Usar el SMTP de la aplicación',
    en: 'Use the application SMTP',
  },
  'settings.alerts.smtpUseOwn': {
    es: 'Servidor SMTP propio para este canal',
    en: 'Dedicated SMTP server for this channel',
  },
  'settings.alerts.smtpUseAppNote': {
    es: 'Sin repetir datos: usa el SMTP configurado en Ajustes → Sistema y sigue cualquier cambio que hagas ahí.',
    en: 'No need to repeat it: uses the SMTP configured in Settings → System and follows any later change there.',
  },
  'settings.alerts.smtpAppNotConfigured': {
    es: 'El SMTP de la aplicación aún no está configurado (Ajustes → Sistema).',
    en: 'The application SMTP is not configured yet (Settings → System).',
  },
  'settings.alerts.smtpIsAppSource': {
    es: 'Este canal es la fuente del SMTP de la aplicación, así que necesita su servidor propio.',
    en: 'This channel is the source of the application SMTP, so it needs its own server.',
  },
  'settings.alerts.smtpAppBadge': { es: 'SMTP de la aplicación', en: 'Application SMTP' },
  'settings.alerts.smtpNote': {
    es: 'Servidor SMTP exclusivo de este canal de alerta. No afecta ni reemplaza el SMTP de recuperación de contraseña (pestaña TLS / Sistema).',
    en: 'SMTP server exclusive to this alert channel. Does not affect or replace the password-recovery SMTP (TLS / System tab).',
  },
  'settings.alerts.templateLabel': { es: 'Plantilla de mensaje', en: 'Message template' },
  'settings.alerts.preview': { es: 'Vista previa', en: 'Preview' },
  'settings.alerts.eventsLabel': { es: 'Eventos', en: 'Events' },
  'settings.alerts.channelConfigured': { es: 'Configurado', en: 'Configured' },
  // Formulario de Viewers
  'settings.viewers.createTitle': { es: 'Crear Usuario Viewer', en: 'Create Viewer User' },
  'settings.viewers.editTitle': { es: 'Editar Permisos', en: 'Edit Permissions' },
  'settings.viewers.desc': {
    es: 'Asigna credenciales y permisos granulares de visualización.',
    en: 'Assign credentials and granular view permissions.',
  },
  'settings.viewers.username': { es: 'Nombre de Usuario', en: 'Username' },
  'settings.viewers.email': { es: 'Correo (Opcional)', en: 'Email (Optional)' },
  'settings.viewers.password': { es: 'Contraseña', en: 'Password' },
  'settings.viewers.minChars': { es: 'Mínimo 8 caracteres', en: 'Minimum 8 characters' },
  'settings.viewers.extSession': {
    es: 'Extended TV Session (1 año)',
    en: 'Extended TV Session (1 year)',
  },
  'settings.viewers.granularPerms': { es: 'Permisos Granulares', en: 'Granular Permissions' },
  'settings.viewers.addPerm': { es: 'Añadir', en: 'Add' },
  'settings.viewers.createBtn': { es: 'Crear Viewer', en: 'Create Viewer' },
  'settings.viewers.updateBtn': { es: 'Actualizar Viewer', en: 'Update Viewer' },
  'settings.viewers.cancel': { es: 'Cancelar', en: 'Cancel' },
  'settings.viewers.list': { es: 'Lista de Viewers', en: 'Viewer List' },
  'settings.viewers.noViewers': { es: 'No hay Viewers creados.', en: 'No Viewers created yet.' },
  'settings.viewers.viewAll': { es: 'Ver todo (All)', en: 'View all (All)' },
  'settings.viewers.viewGroup': { es: 'Ver Grupo específico', en: 'View specific group' },
  'settings.viewers.viewMonitor': { es: 'Ver Monitor específico', en: 'View specific monitor' },
  'settings.viewers.selectGroup': { es: 'Selecciona Grupo', en: 'Select Group' },
  'settings.viewers.selectMonitor': { es: 'Selecciona Monitor', en: 'Select Monitor' },
  'settings.viewers.active': { es: 'activos', en: 'active' },
  'settings.viewers.permsLabel': { es: 'Permisos', en: 'Permissions' },
  'settings.viewers.viewAllShort': { es: 'Ver todo', en: 'View all' },
  'settings.viewers.key': { es: 'Clave', en: 'Password' },
  // Autenticación (Login y Register)
  'auth.login.title': { es: 'Ingresar', en: 'Sign In' },
  'auth.login.subtitle': {
    es: 'Plataforma premium de monitoreo de infraestructura',
    en: 'Premium infrastructure monitoring platform',
  },
  'auth.login.email': { es: 'Correo Electrónico', en: 'Email Address' },
  'auth.login.identifier': { es: 'Correo o Usuario', en: 'Email or Username' },
  'auth.login.password': { es: 'Contraseña', en: 'Password' },
  'auth.login.btn': { es: 'Ingresar', en: 'Sign In' },
  'auth.login.btnLoading': { es: 'Iniciando sesión...', en: 'Signing in...' },
  'auth.login.noAccount': {
    es: '¿No tienes una cuenta de administrador?',
    en: "Don't have an admin account?",
  },
  'auth.login.registerHere': { es: 'Regístrate aquí', en: 'Register here' },
  'auth.login.error': {
    es: 'Credenciales incorrectas. Verifica tu usuario/correo y contraseña.',
    en: 'Incorrect credentials. Please verify your username/email and password.',
  },
  'auth.login.serverUnavailable': {
    es: 'El servidor aún está iniciando o no responde. Intenta nuevamente en unos segundos.',
    en: 'The server is still starting up or unreachable. Please try again in a few seconds.',
  },
  'auth.login.forgotPassword': { es: '¿Olvidaste tu contraseña?', en: 'Forgot your password?' },
  'auth.login.showPassword': { es: 'Mostrar contraseña', en: 'Show password' },
  'auth.login.hidePassword': { es: 'Ocultar contraseña', en: 'Hide password' },
  'auth.forgotPassword.subtitle': {
    es: 'Ingresa tu correo y te enviaremos instrucciones para recuperar tu contraseña.',
    en: "Enter your email and we'll send you instructions to recover your password.",
  },
  'auth.forgotPassword.email': { es: 'Correo Electrónico', en: 'Email Address' },
  'auth.forgotPassword.btn': { es: 'Enviar instrucciones', en: 'Send instructions' },
  'auth.forgotPassword.btnLoading': { es: 'Enviando...', en: 'Sending...' },
  'auth.forgotPassword.sent': {
    es: 'Si el correo existe en el sistema, recibirás instrucciones para recuperar tu contraseña en breve.',
    en: 'If the email exists in the system, you will receive recovery instructions shortly.',
  },
  'auth.forgotPassword.haveTokenBtn': {
    es: 'Ya tengo el código del correo →',
    en: 'I already have the code from the email →',
  },
  'auth.forgotPassword.haveToken': { es: '¿Ya tienes un código?', en: 'Already have a code?' },
  'auth.forgotPassword.unavailable': {
    es: 'La recuperación por correo no está habilitada en este servidor (no hay SMTP configurado). Pide a un administrador que restablezca tu contraseña.',
    en: 'Email recovery is not enabled on this server (no SMTP configured). Ask an administrator to reset your password.',
  },
  'auth.forgotPassword.noEmail': {
    es: '¿Tu cuenta no tiene correo (solo nombre de usuario)? Pide a tu administrador que restablezca tu contraseña desde Ajustes → Viewers.',
    en: 'Does your account have no email (username only)? Ask your administrator to reset your password from Settings → Viewers.',
  },
  'auth.forgotPassword.backToLogin': { es: 'Volver al inicio de sesión', en: 'Back to login' },
  'auth.resetPassword.subtitle': {
    es: 'Ingresa tu nueva contraseña.',
    en: 'Enter your new password.',
  },
  'auth.resetPassword.token': { es: 'Token de recuperación', en: 'Recovery token' },
  'auth.resetPassword.tokenPlaceholder': {
    es: 'Pega aquí el código que recibiste por correo',
    en: 'Paste the code you received by email here',
  },
  'auth.resetPassword.tokenHint': {
    es: 'Si hiciste clic en el enlace del correo, ya viene completado.',
    en: 'If you clicked the link in the email, this is already filled in.',
  },
  'auth.resetPassword.newPassword': { es: 'Nueva Contraseña', en: 'New Password' },
  'auth.resetPassword.policy': {
    es: 'Mínimo 8 caracteres (12 para administradores), con al menos una letra y un número.',
    en: 'At least 8 characters (12 for administrators), with at least one letter and one number.',
  },
  'auth.resetPassword.confirmPassword': { es: 'Confirmar Contraseña', en: 'Confirm Password' },
  'auth.resetPassword.mismatch': {
    es: 'Las contraseñas no coinciden.',
    en: 'Passwords do not match.',
  },
  'auth.resetPassword.btn': { es: 'Restablecer contraseña', en: 'Reset password' },
  'auth.resetPassword.btnLoading': { es: 'Restableciendo...', en: 'Resetting...' },
  'auth.resetPassword.success': {
    es: 'Contraseña restablecida correctamente. Redirigiendo al inicio de sesión...',
    en: 'Password reset successfully. Redirecting to login...',
  },
  'auth.resetPassword.error': {
    es: 'El enlace de recuperación es inválido o ha expirado.',
    en: 'The recovery link is invalid or has expired.',
  },
  'auth.register.title': {
    es: 'Registro de Administrador Inicial',
    en: 'Initial Admin Registration',
  },
  'auth.register.fullName': { es: 'Nombre Completo', en: 'Full Name' },
  'auth.register.btn': { es: 'Registrar Administrador', en: 'Register Administrator' },
  'auth.register.btnLoading': { es: 'Registrando...', en: 'Registering...' },
  'auth.register.hasAccount': {
    es: '¿Ya tienes una cuenta de administrador?',
    en: 'Already have an admin account?',
  },
  'auth.register.loginHere': { es: 'Inicia sesión aquí', en: 'Log in here' },
  'auth.register.success': {
    es: 'Administrador registrado correctamente. Redirigiendo...',
    en: 'Administrator successfully registered. Redirecting...',
  },
  'auth.register.error': {
    es: 'Error al registrar administrador. Intenta de nuevo.',
    en: 'Error registering administrator. Please try again.',
  },
  // Perfil
  'settings.profile.changeTitle': {
    es: 'Cambiar Contraseña Administrativa',
    en: 'Change Admin Password',
  },
  'settings.profile.changeDesc': {
    es: 'Establece una nueva clave para resguardar la seguridad de la consola.',
    en: 'Set a new key to protect console access.',
  },
  'settings.profile.currentPass': { es: 'Contraseña Actual', en: 'Current Password' },
  'settings.profile.newPass': { es: 'Nueva Contraseña', en: 'New Password' },
  'settings.profile.confirmPass': { es: 'Confirmar Nueva Contraseña', en: 'Confirm New Password' },
  'settings.profile.saveBtn': { es: 'Actualizar Contraseña', en: 'Update Password' },
  'settings.profile.sessionsTitle': { es: 'Sesiones', en: 'Sessions' },
  'settings.profile.sessionsDesc': {
    es: 'Cierra tu sesión en todos los demás equipos y pantallas (incluidas las TV/Kiosko). Este dispositivo sigue conectado.',
    en: 'Signs you out on every other device and screen (including TV/Kiosk). This device stays signed in.',
  },
  'settings.profile.sessionsBtn': {
    es: 'Cerrar sesión en los demás dispositivos',
    en: 'Sign out other devices',
  },
  'settings.profile.sessionsConfirm': { es: 'Sí, cerrar las demás', en: 'Yes, sign them out' },
  'settings.profile.sessionsCancel': { es: 'Cancelar', en: 'Cancel' },
  'settings.profile.sessionsDone': {
    es: 'Se cerró la sesión en los demás dispositivos.',
    en: 'Other devices were signed out.',
  },
  'settings.profile.sessionsError': {
    es: 'No se pudieron cerrar las sesiones.',
    en: 'Could not sign out the other sessions.',
  },
  // Viewers - cambio de contraseña
  'settings.viewers.changePass': { es: 'Cambiar Contraseña', en: 'Change Password' },
  // Respaldos
  'settings.backups.sectionTitle': {
    es: 'Copia de Seguridad y Restauración',
    en: 'Backup & Restore',
  },
  'settings.backups.sectionDesc': {
    es: 'Permite portar o respaldar la configuración completa de todos tus monitores en formato JSON.',
    en: 'Export or restore the complete configuration of all your monitors in JSON format.',
  },
  'settings.backups.exportBtn': { es: 'Exportar Respaldo', en: 'Export Backup' },
  'settings.backups.exportDesc': {
    es: 'Descarga la lista como .json',
    en: 'Download configuration as .json',
  },
  'settings.backups.importBtn': { es: 'Importar Respaldo', en: 'Import Backup' },
  'settings.backups.importDesc': {
    es: 'Carga un archivo .json existente',
    en: 'Load an existing .json file',
  },
  'settings.backups.passphraseLabel': { es: 'Contraseña del archivo', en: 'File password' },
  'settings.backups.passphrasePlaceholder': {
    es: 'Mínimo 6 caracteres',
    en: 'At least 6 characters',
  },
  'settings.backups.passphraseHint': {
    es: 'El respaldo se descarga cifrado con esta contraseña y la vas a necesitar para importarlo. Azkin no la guarda: si la pierdes, el archivo no se puede abrir.',
    en: 'The backup is downloaded encrypted with this password and you will need it to import it. Azkin does not store it: if you lose it, the file cannot be opened.',
  },
  'settings.backups.passphraseRequired': {
    es: 'Escribe una contraseña de al menos 6 caracteres para cifrar el respaldo.',
    en: 'Enter a password of at least 6 characters to encrypt the backup.',
  },
  'settings.backups.passphraseNeededToImport': {
    es: 'Este respaldo está cifrado: escribe su contraseña en "Contraseña del archivo" y vuelve a elegirlo.',
    en: 'This backup is encrypted: enter its password in "File password" and select it again.',
  },
  // Comunes
  'common.cancel': { es: 'Cancelar', en: 'Cancel' },
  'common.confirm': { es: 'Confirmar', en: 'Confirm' },
  'common.save': { es: 'Guardar', en: 'Save' },
  'common.delete': { es: 'Eliminar', en: 'Delete' },
  'common.edit': { es: 'Editar', en: 'Edit' },
  // Dashboard General
  'dashboard.title': { es: 'Dashboard General', en: 'General Dashboard' },
  'dashboard.subtitle': {
    es: 'Monitoreo consolidado de infraestructura y agentes de red.',
    en: 'Consolidated infrastructure and network agent monitoring.',
  },
  'dashboard.statUp': { es: 'Activos (UP)', en: 'Active (UP)' },
  'dashboard.statDown': { es: 'Caídos (DOWN)', en: 'Down (DOWN)' },
  'dashboard.statPending': { es: 'Verificando (PEND.)', en: 'Checking (PEND.)' },
  'dashboard.statTotal': { es: 'Total Monitores', en: 'Total Monitors' },
  'dashboard.incidentLog': { es: 'Bitácora de Incidentes Recientes', en: 'Recent Incident Log' },
  'dashboard.refresh': { es: 'Refrescar', en: 'Refresh' },
  'dashboard.colMonitor': { es: 'Monitor', en: 'Monitor' },
  'dashboard.colStatus': { es: 'Estado', en: 'Status' },
  'dashboard.colDatetime': { es: 'Fecha/Hora', en: 'Date/Time' },
  'dashboard.colMessage': { es: 'Mensaje descriptivo', en: 'Descriptive Message' },
  'dashboard.noEvents': {
    es: 'Sin eventos reportados en las últimas 24 horas. Todo el sistema está operando limpiamente.',
    en: 'No events reported in the last 24 hours. All systems operating cleanly.',
  },
  // Modal de Agregar/Editar Monitor
  'monitor.modal.addTitle': { es: 'Agregar Nuevo Monitor', en: 'Add New Monitor' },
  'monitor.modal.editTitle': { es: 'Modificar Monitor', en: 'Edit Monitor' },
  'monitor.modal.subtitle': {
    es: 'Configura los parámetros del agente y comprobaciones.',
    en: 'Configure agent parameters and checks.',
  },
  'monitor.modal.sec1': { es: '1. Información Básica', en: '1. Basic Information' },
  'monitor.modal.name': { es: 'Nombre Descriptivo', en: 'Descriptive Name' },
  'monitor.modal.type': { es: 'Tipo de Monitor', en: 'Monitor Type' },
  'monitor.modal.target': { es: 'Target / Host / IP', en: 'Target / Host / IP' },
  'monitor.modal.sameHostLabel': {
    es: 'Este objetivo vive en el mismo servidor que Azkin',
    en: 'This target lives on the same server as Azkin',
  },
  'monitor.modal.sameHostHint': {
    es: 'Azkin y este objetivo corren en la misma máquina física (otro contenedor, otro Docker Compose, o un proceso nativo). Si el chequeo directo falla por red (no porque el servicio esté realmente caído), Azkin reintentará automáticamente por una ruta interna antes de marcarlo como caído. Márcalo solo si es realmente el mismo servidor: el reintento se hace contra el servidor de Azkin, así que en otro equipo podría mostrar UP algo que está caído.',
    en: 'Azkin and this target run on the same physical machine (another container, another Docker Compose stack, or a native process). If the direct check fails due to networking (not because the service is actually down), Azkin will automatically retry over an internal route before marking it down. Only check this if it really is the same server: the retry targets the Azkin server, so for any other machine it could report UP something that is down.',
  },
  'monitor.modal.ignoreTlsLabel': {
    es: 'Ignorar validación de certificado SSL/TLS',
    en: 'Ignore SSL/TLS certificate validation',
  },
  'monitor.modal.skipCveLabel': {
    es: 'Omitir análisis de vulnerabilidades (CVE)',
    en: 'Skip vulnerability analysis (CVE)',
  },
  'monitor.modal.skipCveHint': {
    es: 'Útil para sitios externos o de terceros que solo monitoreas por disponibilidad: no detecta versiones ni envía alertas CVE. Nota: si una web pasa por un CDN o WAF, a veces oculta versiones y no mostrará CVEs (puedes usar Heredar de otro sitio o Alta manual en Seguridad).',
    en: 'Useful for external or third-party sites monitored only for uptime: skips software fingerprinting and CVE alerts. Note: sites behind a CDN or WAF may hide versions and show no CVEs (use Inherit or Manual entry in Security).',
  },
  'monitor.modal.noChannelSelected': {
    es: 'Selecciona al menos un canal de notificación en "Canales de Alerta" antes de guardar — hay varios configurados y ninguno quedaría avisado si el monitor se cae.',
    en: 'Select at least one notification channel under "Alert Channels" before saving — several are configured and none would be notified if the monitor goes down.',
  },
  'monitor.modal.keywordLabel': { es: 'Palabra clave (opcional)', en: 'Keyword (optional)' },
  'monitor.modal.keywordPlaceholder': {
    es: 'Ej. "Bienvenido" o "Error 500"',
    en: 'E.g. "Welcome" or "Error 500"',
  },
  'monitor.modal.keywordPresence': { es: 'Debe estar presente', en: 'Must be present' },
  'monitor.modal.keywordAbsence': { es: 'Debe estar ausente', en: 'Must be absent' },
  'monitor.modal.userAgentLabel': {
    es: 'User-Agent personalizado (opcional)',
    en: 'Custom User-Agent (optional)',
  },
  'monitor.modal.userAgentPlaceholder': {
    es: 'Vacío = Chrome de escritorio (evade bloqueos básicos de WAF)',
    en: 'Empty = desktop Chrome (evades basic WAF blocks)',
  },
  'monitor.modal.ignoreTlsHint': {
    es: 'Actívalo si este HTTPS usa un certificado autofirmado, vencido, o emitido por una CA interna/corporativa que tu navegador confía pero el contenedor de Azkin no (caso típico: acceder por IP en vez de dominio). Sin esto, el chequeo falla con "fetch failed" aunque el servicio esté arriba y tu navegador lo cargue sin problema.',
    en: 'Enable this if the HTTPS service uses a self-signed, expired, or internal/corporate-CA certificate that your browser trusts but the Azkin container does not (typical case: accessing by IP instead of domain). Without this, the check fails with "fetch failed" even though the service is up and loads fine in your browser.',
  },
  'monitor.modal.sec2': { es: '2. Temporizadores y Umbrales', en: '2. Timers & Thresholds' },
  'monitor.modal.interval': { es: 'Intervalo (Seg.)', en: 'Interval (Sec.)' },
  'monitor.modal.retries': { es: 'Reintentos', en: 'Retries' },
  'monitor.modal.retryInterval': { es: 'Int. Reintento (Seg.)', en: 'Retry Int. (Sec.)' },
  'monitor.modal.sec3': { es: '3. Agrupación y Clasificación', en: '3. Grouping & Classification' },
  'monitor.modal.group': { es: 'Grupo Jerárquico', en: 'Hierarchical Group' },
  'monitor.modal.tags': { es: 'Etiquetas (Separadas por Coma)', en: 'Tags (Comma Separated)' },
  'monitor.modal.sec4': { es: '4. Canales de Alerta Activos', en: '4. Active Alert Channels' },
  'monitor.modal.noChannels': {
    es: 'No has configurado canales de alerta todavía. Configúralos en Ajustes.',
    en: 'No alert channels configured yet. Set them up in Settings.',
  },
  'monitor.modal.sec5': {
    es: '5. Integridad Visual (Anti-Defacement)',
    en: '5. Visual Integrity (Anti-Defacement)',
  },
  'monitor.modal.integrityCheck': {
    es: 'Activar Monitoreo de Integridad Visual',
    en: 'Enable Visual Integrity Monitoring',
  },
  'monitor.modal.integrityProfile': { es: 'Perfil de Integridad', en: 'Integrity Profile' },
  'monitor.modal.integrityThreshold': { es: 'Umbral de Tolerancia', en: 'Tolerance Threshold' },
  'monitor.modal.cssSelectors': {
    es: 'Selectores CSS Excluidos (Comas)',
    en: 'Excluded CSS Selectors (Commas)',
  },
  'monitor.modal.snmpSec': { es: 'Campos de SNMP', en: 'SNMP Fields' },
  'monitor.modal.snmpVersion': { es: 'Versión SNMP', en: 'SNMP Version' },
  'monitor.modal.snmpPort': { es: 'Puerto SNMP', en: 'SNMP Port' },
  'monitor.modal.snmpOid': { es: 'OID a Consultar', en: 'OID to Query' },
  'monitor.modal.snmpCommunity': { es: 'Comunidad SNMP', en: 'SNMP Community' },
  'monitor.modal.snmpUser': { es: 'Usuario SNMPv3', en: 'SNMPv3 Username' },
  'monitor.modal.snmpAuthProto': { es: 'Protocolo Autenticación', en: 'Auth Protocol' },
  'monitor.modal.snmpAuthKey': { es: 'Clave Autenticación', en: 'Auth Key' },
  'monitor.modal.snmpPrivProto': { es: 'Protocolo Privacidad', en: 'Privacy Protocol' },
  'monitor.modal.snmpPrivKey': { es: 'Clave Privacidad', en: 'Privacy Key' },
  'monitor.modal.httpSec': { es: 'Configuración HTTP', en: 'HTTP Configuration' },
  'monitor.modal.portSec': { es: 'Configuración del Puerto', en: 'Port Configuration' },
  'monitor.modal.portNum': { es: 'Número de Puerto', en: 'Port Number' },
  'monitor.modal.portProtocol': { es: 'Protocolo', en: 'Protocol' },
  'monitor.modal.portProtocolUdpHint': {
    es: 'UDP no tiene confirmación de conexión: si nadie responde dentro del timeout se asume el puerto abierto (mismo criterio que usan los escáneres de puertos). Solo un rechazo explícito de la red se reporta como caído.',
    en: 'UDP has no connection handshake: if nothing replies within the timeout the port is assumed open (same convention port scanners use). Only an explicit network rejection is reported as down.',
  },
  'monitor.modal.dnsSec': {
    es: 'Configuración Avanzada (opcional)',
    en: 'Advanced Configuration (optional)',
  },
  'monitor.modal.dnsResolver': {
    es: 'IP del Servidor DNS a Monitorear',
    en: 'DNS Server IP to Monitor',
  },
  'monitor.modal.dnsResolverHint': {
    es: 'Se comprueba que el servidor esté vivo (puerto 53) y que además resuelva consultas DNS correctamente — no solo ping.',
    en: 'Checks that the server is alive (port 53) and actually resolves DNS queries — not just ping.',
  },
  'monitor.modal.dnsResolverRequired': {
    es: 'Ingresa la IP del servidor DNS que quieres monitorear.',
    en: 'Enter the IP of the DNS server you want to monitor.',
  },
  'monitor.modal.dnsRecord': { es: 'Tipo de Registro DNS', en: 'DNS Record Type' },
  'monitor.modal.targetDns': {
    es: 'Dominio de Prueba (a resolver)',
    en: 'Test Domain (to resolve)',
  },
  'monitor.modal.targetDnsHint': {
    es: 'Es solo un dato de ejemplo (example.com), no depende de ningún proveedor externo. Si tu servidor DNS es interno y no resuelve nombres de internet, cámbialo por un hostname interno que sí deba resolver.',
    en: "Just a placeholder (example.com), no dependency on any external provider. If your DNS server is internal-only and can't resolve internet names, swap it for an internal hostname it should actually resolve.",
  },
  'monitor.modal.saving': { es: 'Guardando...', en: 'Saving...' },
  'monitor.modal.saveBtn': { es: 'Guardar Monitor', en: 'Save Monitor' },
  'monitor.modal.deleteTitle': { es: '¿Eliminar Monitor?', en: 'Delete Monitor?' },
  'monitor.modal.deleteMsg': {
    es: '¿Estás seguro de eliminar este monitor? Se borrarán permanentemente sus métricas e historial de red.',
    en: 'Are you sure you want to delete this monitor? Its metrics and network history will be permanently deleted.',
  },
  'monitor.modal.pushPassive': { es: 'Push (Pasivo)', en: 'Push (Passive)' },
  'monitor.modal.debugLabel': { es: 'Modo debug (diagnóstico)', en: 'Debug mode (diagnostics)' },
  'monitor.modal.debugHint': {
    es: 'Se sigue chequeando igual, pero NO envía correos ni alertas, no cuenta en el uptime ni en los informes, y registra cada chequeo con el máximo detalle (DNS, conexión, TLS, HTTP, decisión del motor). El análisis está en Ajustes → Debug.',
    en: 'It keeps being checked as usual, but sends NO emails or alerts, is excluded from uptime and reports, and records every check in full detail (DNS, connection, TLS, HTTP, engine decision). The analysis is in Settings → Debug.',
  },
  'monitor.modal.debugDuration': { es: 'Duración', en: 'Duration' },
  'monitor.modal.debugExtendHint': {
    es: 'Al guardar se recalcula desde ahora (extender).',
    en: 'Saving recalculates it from now (extend).',
  },
  'monitor.modal.debugUnlimitedWarn': {
    es: 'Sin vencimiento: este monitor no enviará alertas hasta que desactives el modo debug. El dashboard mostrará un aviso mientras tanto.',
    en: 'No expiry: this monitor will not send alerts until you turn debug mode off. The dashboard shows a warning meanwhile.',
  },
  'monitor.modal.debugDeleteTraces': {
    es: 'Borrar también sus trazas al desactivar',
    en: 'Also delete its traces when turning it off',
  },
  'monitor.modal.debugUntil': { es: 'Vence:', en: 'Expires:' },
  'monitor.modal.debugNoLimit': { es: 'Sin vencimiento', en: 'No expiry' },
  'monitor.modal.pushUrl': { es: 'URL de push', en: 'Push URL' },
  'monitor.modal.pushUrlHint': {
    es: 'Llámala (GET o POST) cada vez que termine tu tarea. Parámetros opcionales: ?status=up|down&msg=...&ping=ms. Si no llega ninguna llamada dentro del intervalo, el monitor pasa a DOWN.',
    en: 'Call it (GET or POST) every time your job finishes. Optional params: ?status=up|down&msg=...&ping=ms. If no call arrives within the interval, the monitor goes DOWN.',
  },
  'monitor.modal.pushUrlAfterSave': {
    es: 'La URL de push se genera al guardar el monitor; vuelve a abrirlo para copiarla.',
    en: 'The push URL is generated when the monitor is saved; reopen it to copy it.',
  },
  'monitor.modal.copy': { es: 'Copiar', en: 'Copy' },
  // Detalles de Monitor
  'monitor.detail.latency': { es: 'Latencia Actual', en: 'Current Latency' },
  'monitor.detail.avgLatency': { es: 'Latencia Promedio', en: 'Average Latency' },
  'monitor.detail.uptime24h': { es: 'Uptime 24h', en: 'Uptime 24h' },
  'monitor.detail.lastCheck': { es: 'Último Chequeo', en: 'Last Checked' },
  'monitor.detail.never': { es: 'Nunca', en: 'Never' },
  'monitor.detail.sslCert': { es: 'Cert. SSL', en: 'SSL Cert' },
  'monitor.detail.domainWhois': { es: 'Dominio (WHOIS)', en: 'Domain (WHOIS)' },
  'monitor.detail.edgeProtection': { es: 'WAF / CDN / Proxy', en: 'WAF / CDN / Proxy' },
  'monitor.detail.noEdge': { es: 'Directo (sin proxy)', en: 'Direct (no proxy)' },
  'monitor.detail.edgeDetected': { es: 'Detectado en cabeceras HTTP', en: 'Detected in HTTP headers' },
  'monitor.detail.days': { es: 'días', en: 'days' },
  'monitor.detail.unavailable': { es: 'No disponible', en: 'Unavailable' },
  'monitor.detail.checking': { es: 'Verificando...', en: 'Checking...' },
  'monitor.detail.querying': { es: 'Consultando...', en: 'Querying...' },
  'monitor.detail.historyTitle': {
    es: 'Historial de Disponibilidad (Últimos 30 chequeos)',
    en: 'Availability History (Last 30 checks)',
  },
  'monitor.detail.statusUp': { es: 'Operativo', en: 'Operational' },
  'monitor.detail.statusDown': { es: 'Caída detectada', en: 'Downtime detected' },
  'monitor.detail.statusLocalDown': {
    es: 'Error de red local (ISP Outage)',
    en: 'Local network error (ISP Outage)',
  },
  'monitor.detail.noData': { es: 'Sin datos', en: 'No data' },
  'monitor.detail.timeAgo30': { es: '30 chequeos atrás', en: '30 checks ago' },
  'monitor.detail.timeNow': { es: 'Ahora mismo', en: 'Just now' },
  'monitor.detail.latencyHistory': { es: 'Historial de Latencia (ms)', en: 'Latency History (ms)' },
  'dashboard.localOutageBanner': {
    es: '⚠️ Posible caída de conectividad local detectada (ISP Outage). Los fallos reportados durante este periodo pueden deberse a la falta de conexión del servidor de monitoreo.',
    en: '⚠️ Possible local network outage detected (ISP Outage). Downtimes reported during this period may be due to monitoring server disconnection.',
  },
  // Detalles de Grupo
  'group.detail.functional': { es: 'Funcional', en: 'Operational' },
  'group.detail.incidents': { es: 'Incidencias', en: 'Issues' },
  'group.detail.checking': { es: 'Verificando', en: 'Checking' },
  'group.detail.title': { es: 'Grupo', en: 'Group' },
  'group.detail.subtitle': {
    es: 'Monitoreo consolidado e historial combinado para el grupo de red.',
    en: 'Consolidated monitoring and combined history for the network group.',
  },
  'group.detail.uptime': { es: 'Uptime Consolidado', en: 'Consolidated Uptime' },
  'group.detail.latency': { es: 'Latencia Promedio', en: 'Average Latency' },
  'group.detail.agents': { es: 'Agentes Activos', en: 'Active Agents' },
  // Modos Temáticos (ex easter egg NyanCat, ver spec/07-modos-tematicos.md)
  'themeMode.button': { es: 'Modo Temático', en: 'Theme Mode' },
  'themeMode.none': { es: 'Ninguno', en: 'None' },
  'themeMode.active': { es: 'Modo activo', en: 'Active mode' },
  'settings.tabThemeModes': { es: 'Modos Temáticos', en: 'Theme Modes' },
  'settings.themeModes.title': { es: 'Modos Temáticos', en: 'Theme Modes' },
  'settings.themeModes.desc': {
    es: 'Habilita o deshabilita los modos temáticos disponibles para todos los usuarios. Agregar un modo nuevo no requiere cambios de código: solo una carpeta de GIFs en el servidor.',
    en: 'Enable or disable the theme modes available to all users. Adding a new mode requires no code changes: just a folder of GIFs on the server.',
  },
  'settings.themeModes.noModes': {
    es: 'No se encontraron modos temáticos.',
    en: 'No theme modes found.',
  },
  'settings.themeModes.filesCount': { es: 'archivos', en: 'files' },
  'settings.themeModes.save': { es: 'Guardar', en: 'Save' },
  'settings.themeModes.saving': { es: 'Guardando...', en: 'Saving...' },
  'settings.themeModes.saved': {
    es: 'Preferencias de modos temáticos actualizadas.',
    en: 'Theme mode settings updated.',
  },
  'settings.themeModes.saveError': {
    es: 'Error al guardar los modos temáticos.',
    en: 'Error saving theme modes.',
  },

  // Herramienta de diagnóstico DNS (navbar) — consulta puntual, no crea monitores.
  'dnsTool.button': { es: 'Herramienta DNS', en: 'DNS Tool' },
  'dnsTool.title': { es: 'Herramienta de Diagnóstico DNS', en: 'DNS Diagnostic Tool' },
  'dnsTool.subtitle': {
    es: 'Consulta puntual — no crea ni modifica monitores.',
    en: 'One-off query — does not create or modify monitors.',
  },
  'dnsTool.tabLookup': { es: 'Resolver', en: 'Resolve' },
  'dnsTool.tabReverse': { es: 'Reversa (IP → Host)', en: 'Reverse (IP → Host)' },
  'dnsTool.hostname': { es: 'Dominio / URL', en: 'Domain / URL' },
  'dnsTool.resolver': { es: 'Servidor DNS (opcional)', en: 'DNS Server (optional)' },
  'dnsTool.resolverHint': {
    es: 'Vacío = resolver del servidor de Azkin',
    en: "Empty = Azkin server's own resolver",
  },
  'dnsTool.recordType': { es: 'Tipo de Registro', en: 'Record Type' },
  'dnsTool.ip': { es: 'Dirección IP', en: 'IP Address' },
  'dnsTool.submit': { es: 'Consultar', en: 'Query' },
  'dnsTool.querying': { es: 'Consultando...', en: 'Querying...' },
  'dnsTool.records': { es: 'Registros encontrados', en: 'Records found' },
  'dnsTool.hostnames': { es: 'Hosts encontrados', en: 'Hosts found' },

  // Patrocinio e identidad de instancia
  'sponsor.cta': { es: 'Patrocinar proyecto', en: 'Sponsor project' },
  'sponsor.tooltip': {
    es: 'Patrocinar el proyecto en GitHub Sponsors',
    en: 'Sponsor the project on GitHub Sponsors',
  },
  'sponsor.loginBannerTitle': { es: '¿Te resulta útil Azkin?', en: 'Find Azkin useful?' },
  'sponsor.loginBannerDesc': {
    es: 'Ayuda a impulsar nuevas mejoras y mantenimiento del proyecto en GitHub Sponsors.',
    en: 'Help support new features and ongoing maintenance on GitHub Sponsors.',
  },
  'settings.system.instanceIdTitle': { es: 'Identidad de instancia', en: 'Instance identity' },
  'settings.system.instanceIdDesc': {
    es: 'Identificador único persistente de esta instalación en base de datos.',
    en: 'Persistent unique identifier for this installation stored in the database.',
  },
  'settings.system.instanceIdCopy': { es: 'Copiar ID', en: 'Copy ID' },
  'settings.system.instanceIdCopied': {
    es: 'ID de instancia copiado al portapapeles.',
    en: 'Instance ID copied to clipboard.',
  },
  'settings.system.sponsorVerified': { es: 'Patrocinio verificado', en: 'Sponsor verified' },

  // Panel de Seguridad / Alertas CVE (spec 11)
  'security.title': { es: 'Seguridad (CVE)', en: 'Security (CVE)' },
  'security.subtitle': {
    es: 'Inventario pasivo de software detectado en tus sitios y alertas de CVEs críticos.',
    en: 'Passive software inventory detected on your sites and critical CVE alerts.',
  },
  'security.tabSummary': { es: 'Resumen', en: 'Summary' },
  'security.tabFindings': { es: 'Hallazgos', en: 'Findings' },
  'security.tabInventory': { es: 'Inventario', en: 'Inventory' },
  'security.tabSite': { es: 'Por sitio', en: 'By site' },
  'security.disabledNotice': {
    es: 'La detección y revisión de CVEs está desactivada. Actívala en Ajustes cuando quieras comenzar.',
    en: 'CVE detection and checking is currently disabled. Enable it in Settings when ready.',
  },
  'security.detectSite': { es: 'Detectar ahora', en: 'Detect now' },
  'security.configureInSettings': {
    es: 'Configurar CVE en Ajustes →',
    en: 'Configure CVE in Settings →',
  },
  'security.quickStatsTitle': { es: 'Vulnerabilidades', en: 'Vulnerabilities' },
  'security.quickStatsLink': {
    es: 'Ir al panel de Seguridad (CVE)',
    en: 'Go to the Security (CVE) panel',
  },
  'security.belowThresholdSuffix': { es: 'bajo umbral', en: 'below threshold' },

  // Cajón de vulnerabilidades del monitor en el Dashboard
  'monitorVulns.title': { es: 'Vulnerabilidades y CVEs', en: 'Vulnerabilities and CVEs' },
  'monitorVulns.skipped': { es: 'CVE omitido', en: 'CVE skipped' },
  'monitorVulns.criticalBadge': { es: 'críticas', en: 'critical' },
  'monitorVulns.openBelowBadge': { es: 'abiertas bajo umbral', en: 'open below threshold' },
  'monitorVulns.noneOpen': { es: 'Sin CVEs abiertos', en: 'No open CVEs' },
  'monitorVulns.viewDetail': { es: 'Ver detalle en Seguridad →', en: 'View details in Security →' },
  'monitorVulns.skippedNotice': {
    es: 'Este sitio tiene activada la opción «Omitir análisis CVE»: solo se monitorea su disponibilidad y no se buscan vulnerabilidades ni se generan alertas.',
    en: 'This site has “Skip CVE analysis” enabled: only availability is monitored, and no vulnerabilities are searched for or alerted on.',
  },
  'monitorVulns.loading': {
    es: 'Cargando análisis CVE del sitio...',
    en: 'Loading CVE analysis for this site...',
  },
  'monitorVulns.loadError': {
    es: 'No se pudo cargar el análisis CVE del sitio.',
    en: 'Could not load the CVE analysis for this site.',
  },
  'monitorVulns.retry': { es: 'Reintentar', en: 'Retry' },
  'monitorVulns.critical': { es: 'Críticas', en: 'Critical' },
  'monitorVulns.openTotal': { es: 'Total abiertas', en: 'Total open' },
  'monitorVulns.software': { es: 'Software detectado', en: 'Detected software' },
  'monitorVulns.lastDetection': { es: 'Última detección', en: 'Last detection' },
  'monitorVulns.pending': { es: 'Pendiente', en: 'Pending' },
  'monitorVulns.detectionError': { es: 'Error en detección', en: 'Detection error' },
  'monitorVulns.threshold': { es: 'Umbral', en: 'Threshold' },
  'monitorVulns.belowThreshold': { es: 'Bajo umbral', en: 'Below threshold' },
  'monitorVulns.manual': { es: 'Manual', en: 'Manual' },
  'monitorVulns.moreFindings': { es: 'CVE adicionales →', en: 'more CVEs →' },
  'monitorVulns.viewPrefix': { es: 'Ver', en: 'View' },
  'monitorVulns.noFindings': {
    es: 'Sin vulnerabilidades abiertas registradas para este monitor.',
    en: 'No open vulnerabilities recorded for this monitor.',
  },
  'monitorVulns.noFindingsCdnPrefix': {
    es: 'Sin vulnerabilidades abiertas registradas para este monitor, el motivo podría ser un CDN / WAF entremedio',
    en: 'No open vulnerabilities recorded for this monitor; this could be due to a CDN / WAF in between',
  },
  'monitorVulns.noFindingsCdnSuffix': {
    es: 'el cual oculta versiones o tendría alguna configuración que niega estas solicitudes.',
    en: 'which hides software versions or has a configuration denying these requests.',
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS;

@Injectable({
  providedIn: 'root',
})
export class LanguageService {
  readonly currentLang = signal<'es' | 'en'>(
    (localStorage.getItem('azkin-lang') as 'es' | 'en') || 'es',
  );

  constructor() {
    effect(() => {
      localStorage.setItem('azkin-lang', this.currentLang());
    });
  }

  setLanguage(lang: 'es' | 'en') {
    this.currentLang.set(lang);
  }

  toggleLanguage() {
    this.currentLang.update((l) => (l === 'es' ? 'en' : 'es'));
  }

  // Traducción basada en mapa de etiquetas básicas de la UI
  t(key: TranslationKey): string {
    return TRANSLATIONS[key][this.currentLang()];
  }
}
