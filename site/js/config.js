// På GitHub Pages er siden bare til lesing og henter analysene fra Workeren.
// På Workerens egen adresse, og lokalt, er API-et på samme adresse. Bare der kan eieren logge inn.
export const API = location.hostname.endsWith('.github.io') ? 'https://aksjeanalyser.william-olstad.workers.dev' : '';
