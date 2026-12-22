# APS Kiosk

Express espone lo stato del PLC su `GET /api/kiosk/state` e serve la build
statica Svelte in produzione. Il backend riceve le letture RFID via socket Unix.

Richiede Node.js 22.12+ della serie 22 oppure Node.js 24 o successivo.
Imposta `IP`, `RACK`, `SLOT`, `DB_NR` e `DB_START` in `.env` usando
la configurazione PLC del kiosk esistente. `DB_AMOUNT` vale 20 byte e
`POLL` vale 200 ms se omessi.

```sh
npm ci
npm run dev
```

Apri `http://127.0.0.1:5173`. Per la build locale esegui `npm run build`
e `npm start`, poi apri `http://127.0.0.1:9999`.

Imposta `KIOSK="Kiosk 1"` in `.env` per personalizzare il titolo. Il nome
viene letto all’avvio del backend.

## Prova dei temi

Grafite è il tema predefinito. Per confrontare le varianti sullo stesso
kiosk, apri uno di questi URL usando la porta configurata in `.env`.

- Grafite: `http://127.0.0.1:9999/?kiosk=1`
- Chiaro: `http://127.0.0.1:9999/?kiosk=1&theme=light`
- Stile originale: `http://127.0.0.1:9999/?kiosk=1&theme=original`

## Video di presentazione

Con il PLC online sulla pagina 1, il kiosk riproduce `sotefin.mp4` in loop
e senza audio, con l’invito a presentare la tessera.

Con il rilevamento del movimento attivo in `aps-kiosk-picamera`, il video
va in pausa dopo 30 secondi di quiete e riprende al primo movimento.
L'invito a presentare la tessera resta visibile. Se la camera è indisponibile,
il video continua a girare in loop.

Copia il video in `frontend/public/sotefin.mp4` prima di eseguire
`npm run build` sul sistema che prepara la build. In sviluppo Vite lo
serve direttamente. Il file è escluso da Git. Se manca o non è riproducibile,
la pagina mostra comunque l’invito a presentare la tessera.

## RFID

Copia dal kiosk esistente gli offset in byte `OFFSET_UID` (8 byte),
`OFFSET_DATA` (4 byte per le tessere con dati) e `OFFSET_BITS` (bit 0 del
watchdog). Con `OFFSET_UID` vuoto la scrittura RFID è indisponibile.

Esegui i due processi con lo stesso utente del sistema. Crea la directory
del socket con permessi privati e stampa la riga di configurazione.

```sh
install -d -m 700 "$HOME/.local/run/aps-kiosk-rfid"
printf 'RFID_SOCKET=%s/.local/run/aps-kiosk-rfid/reader.sock\n' "$HOME"
```

Copia la riga stampata in `aps-kiosk/.env`. Usa lo stesso percorso assoluto
anche per il lettore.

Per aggiornare i processi PM2 già registrati, ricompila prima il lettore con `make`.

```sh
RFID_SOCKET="$HOME/.local/run/aps-kiosk-rfid/reader.sock" pm2 restart aps-kiosk-rfid --update-env
pm2 restart aps-kiosk
```

Con `RFID_SOCKET` vuoto in `aps-kiosk/.env` il kiosk si avvia con RFID
disabilitato. Il processo del lettore richiede la variabile per avviarsi.

Il lettore invia una riga JSON con `uid` e `data`. Il valore `"00000000"` in
`data`, come un campo vuoto o assente, indica una lettura di solo UID.
Il riscontro JSON del kiosk contiene `status` con valore `200` a scrittura
avvenuta, `400` per input non valido, `409` se il PLC sta ancora elaborando
il tag precedente e `503` quando la scrittura è indisponibile.
Dopo una disconnessione il kiosk si ricollega per ricevere le nuove letture.
Per il collaudo presenta una tessera e verifica il cambio di stato deciso dal PLC.

### Inizializza tessera

Apri il menu tecnico con la pressione di 3 secondi e il PIN. Seleziona
**Inizializza tessera**, inserisci il codice parcheggio di due cifre e il
numero tessera di quattro cifre, inclusi gli eventuali zeri iniziali.
Premi **Inizializza tessera**, poi presenta una sola tessera entro 15 secondi
e tienila ferma fino all’esito.

Il lettore MFRC630 usa la stessa procedura per una MIFARE Classic 1K/4K
vergine con chiavi di fabbrica e per una tessera già scritta con chiavi
compatibili. Verifica la scrittura rileggendo il blocco 4. Il tag usato per
l’inizializzazione viene gestito dal lettore e l’accesso ordinario riprende
alla presentazione successiva. Il lettore può restare configurato con
`ONLY_UID=false` e `VERIFICA_CARD=true` anche per inizializzare tessere
vergini. Il kiosk usa il loro UID solo per una richiesta di inizializzazione
attiva.

Dalla stessa schermata, premi **Verifica tessera** e presenta una tessera
entro 15 secondi. Il kiosk mostra il codice parcheggio e il numero tessera
oppure indica se è vergine, il codice è danneggiato o la lettura non
è riuscita. L’esito resta nella schermata RFID. La verifica non scrive
sulla tessera e non inoltra la lettura al PLC.

## Conferma di uscita

Alla pagina PLC 7, il kiosk presenta le tre domande di conferma. Il backend
invia una pressione e un rilascio sul bit 7 per Sì e sul bit 6 per No,
a partire da `OFFSET_BITS`. Dopo la terza risposta attende il cambio pagina
del PLC. Se la sequenza in corso è incerta, il kiosk permette di annullarla e
ripartire con una nuova lettura della tessera.

## Chiusura del portone

Alla pagina PLC 2, il pulsante Chiudi mantiene attivo il bit 8 a partire da
`OFFSET_BITS` e mostra lo stato da `closeMesg`. Il frontend rinnova la pressione
finché il pulsante è premuto. Il backend rilascia il bit al rilascio, al
cambio pagina o dopo 400 ms senza rinnovo. Se perde la comunicazione PLC,
azzera il bit prima di riprendere il watchdog. Il passaggio al PIN è deciso
dal PLC.

## Tastierino PIN

Alla pagina PLC 3, il kiosk mostra un tastierino esadecimale e tre indicatori
mascherati. Configura in `.env` l’offset in byte di `R.KEY` (`OFFSET_KEY=54`
per il DB del kiosk usato finora). La rotta `POST /api/kiosk/key` invia ogni
tasto come pressione e rilascio. Il PLC valida il PIN e decide l’esito.

## Esito dell’operazione

Le pagine PLC 4 e 5 mostrano rispettivamente il messaggio associato
a `errorMesg` o `successMesg` nella lingua del kiosk. Per i codici sconosciuti
la pagina 4 mostra un errore generico e la pagina 5 indica che l’esito
non è disponibile. Il PLC decide il ritorno alla schermata di attesa.

## Configurazione di rete

La pagina PLC 11 mostra gli indirizzi IPv4 con prefisso CIDR rilevati
sull’interfaccia, oltre a profilo attivo, gateway e DNS letti con `nmcli`
senza privilegi amministrativi.

Dalla pagina 1 o con il PLC irraggiungibile, tieni premuto per 3 secondi
nell’angolo in alto a destra e inserisci il PIN per aprire la pagina 11.
Imposta `NETWORK_PIN` in `.env` con tre cifre, anche con zero iniziale.
Con un PIN assente o non valido l’accesso locale è disabilitato. Dopo
cinque tentativi errati il backend blocca i tentativi per un minuto.
Premi **Esci** per tornare alla schermata del PLC. Durante la prova di rete
la pagina resta aperta anche se il PLC torna online e cambia schermata.

L’interfaccia predefinita è `eth0`. Se sulla Pi ha un altro nome, imposta
`NETWORK_INTERFACE` in `.env` e riavvia il backend. Per confrontare i valori
sulla Pi, esegui `nmcli -f GENERAL.CONNECTION,IP4.ADDRESS,IP4.GATEWAY,IP4.DNS device show eth0`
usando il nome dell’interfaccia configurata.

### Modifica dalla pagina 11

Per abilitare **Modifica**, imposta `NETWORK_EDIT=1` in `.env` e riavvia
`aps-kiosk`. La modifica si applica al profilo Ethernet attivo e permette
di scegliere DHCP o IPv4 manuale. Inserisci gli indirizzi manuali con il
prefisso CIDR, per esempio `192.168.20.10/24`.
Separa più indirizzi o DNS con una virgola. In modalità DHCP, con il campo
DNS vuoto la Pi usa i DNS ricevuti dal server DHCP.

Dalla schermata aperta con la pressione lunga, **Applica** prova la
configurazione anche con il PLC offline. La schermata mostra i valori
effettivi. Premi **Conferma e salva** e reinserisci il PIN entro i 30 secondi
della prova. **Ripristina** funziona senza PIN. Un errore o la scadenza
avviano il ripristino. Il checkpoint di
NetworkManager scade autonomamente anche se il backend si arresta.

Quando è il PLC a selezionare la pagina 11, il backend salva dopo una
nuova lettura riuscita dal PLC.

Il processo PM2 usa `nmcli` e `busctl` con l’utente del sistema che esegue
il kiosk. Con lo stesso utente, verifica i permessi con
`nmcli general permissions`. Se le azioni qui sotto non risultano `yes`,
crea il file `/etc/polkit-1/rules.d/49-aps-kiosk-network.rules` con
`sudoedit` sulla Pi. Sostituisci `UTENTE_DEL_SISTEMA` con il nome restituito
da `id -un` nel terminale dell’utente del sistema che esegue PM2. La regola
concede queste azioni NetworkManager all’intero account Linux indicato.

```js
polkit.addRule(function (action, subject) {
  if (subject.user === "UTENTE_DEL_SISTEMA" &&
      (action.id === "org.freedesktop.NetworkManager.network-control" ||
       action.id === "org.freedesktop.NetworkManager.settings.modify.system" ||
       action.id === "org.freedesktop.NetworkManager.checkpoint-rollback")) {
    return polkit.Result.YES;
  }
});
```

## Anteprima della camera

Avvia `aps-kiosk-picamera` sulla Pi con il flusso MJPEG su
`127.0.0.1:8000`. Sul kiosk tieni premuto nell'angolo in alto a destra,
inserisci il PIN di rete e premi **Camera**. **Indietro** chiude
l'anteprima e riporta al menu tecnico. Quando il PLC passa a una pagina
operativa, il kiosk chiude l'anteprima e segue il PLC.

## Prova di riconoscimento facciale

Avvia `aps-kiosk-picamera` con la funzione facciale abilitata come
descritto nel suo README e imposta `FACE_ID=1` in `.env` del kiosk.
Dal menu tecnico, entra con `NETWORK_PIN`, apri **Profili facciali**, scegli
un codice di prova da una a otto cifre e premi **Acquisisci volto**.
Torna alla pagina 1 e premi **Prova riconoscimento facciale**.

Per eliminare un solo profilo, torna in **Profili facciali**, digita il
codice utente e conferma **Rimuovi profilo**. Il codice è subito disponibile
per una nuova registrazione.

Il prototipo mostra l'esito a schermo e non scrive sul PLC. Usa solo
persone informate che partecipano al collaudo. Verifica persone registrate
e sconosciute con illuminazione e distanze diverse, poi misura tempi,
CPU, RAM e fluidità del kiosk. I valori iniziali di confronto sono per
il collaudo. Il prototipo non implementa protezione contro foto e video.

### Flusso volto + PIN

Per il collaudo in banco, configura il PLC perché accetti il numero tessera
con UID a zero e richieda il PIN per un accesso facciale. In `.env` del kiosk
usa `FACE_ID=1`, `FACE_ACCESS=1` e imposta `PARK_ID` al valore del PLC.
Devono essere configurati anche `OFFSET_UID`, `OFFSET_DATA` e gli offset del
flusso PIN. Con `FACE_ACCESS=0` resta disponibile la prova a schermo.

**Accedi con il volto** mostra l’anteprima a specchio della camera al posto
del video durante il tentativo. Il codice riconosciuto viene usato come
numero tessera (per esempio `001` diventa `1`). Il kiosk scrive `PARK_ID`,
il numero tessera e un UID di otto byte a zero. Dopo la presa in carico, il
PLC continua a scegliere le pagine e a verificare il PIN. L’accesso RFID
rimane disponibile dalla pagina iniziale. Collauda con l’apertura inibita
prima di abilitare il flusso operativo.

## Avvio sulla Pi con PM2

Per nascondere il puntatore sul touchscreen, aggiungi `?kiosk=1` all’URL di
Chromium, per esempio `http://127.0.0.1:9999/?kiosk=1`, usando la porta
effettiva del kiosk.

Tieni `aps-kiosk` e `aps-kiosk-rfid` nella stessa directory padre. Compila il
frontend con `npm ci && npm run build` e il lettore con `make` nella rispettiva
repo. Crea la directory del socket e configura `RFID_SOCKET` in
`aps-kiosk/.env` come descritto nella sezione RFID.

Usa lo stesso utente Linux con cui hai collaudato l’accesso al lettore.
Termina eventuali istanze avviate a mano, poi esegui da `aps-kiosk`:

```sh
npm install --global pm2
RFID_SOCKET="$HOME/.local/run/aps-kiosk-rfid/reader.sock" pm2 start ecosystem.config.cjs
pm2 status
```

Per ripristinare i processi al riavvio, esegui `pm2 startup systemd`, poi
esegui il comando mostrato da PM2 e salva la lista con `pm2 save`.

```sh
pm2 status
pm2 restart aps-kiosk
pm2 restart aps-kiosk-rfid
```

PM2 indirizza stdout e stderr dei due processi a `/dev/null` per ridurre le
scritture sulla microSD. Se i processi esistono già in PM2, ricreali dalla
configurazione aggiornata e salva la lista:

```sh
pm2 delete aps-kiosk aps-kiosk-rfid
RFID_SOCKET="$HOME/.local/run/aps-kiosk-rfid/reader.sock" pm2 start ecosystem.config.cjs
pm2 save
```
