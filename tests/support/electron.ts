// Argumentos para lanzar Electron en las pruebas sin que macOS intente
// restaurar ventanas. Cuando una prueba termina matando el proceso (un
// reintento, un tiempo vencido), macOS lo cuenta como un cierre inesperado y en
// el arranque siguiente muestra "se cerró inesperadamente mientras volvía a
// abrir las ventanas". Ese diálogo detiene el arranque hasta que alguien lo
// responde: la app nunca llega a `ready`, la prueba se vence y el ciclo sigue.
// Cocoa lee esta opción de los argumentos del proceso.
export const NO_WINDOW_RESTORE = ['-ApplePersistenceIgnoreState', 'YES']
