# reCAPTCHA audio-challenge solver (prototype)

A standalone Node script that drives a headed Chromium session with
**Puppeteer + stealth plugin**, opens Google's reCAPTCHA demo, switches the
challenge to its **audio** mode, downloads the audio clip, transcribes it with
**Google Cloud Speech-to-Text**, and types the answer back.

This is the throwaway prototype that became the CAPTCHA-handling step in
[`fda-medwatch-submission-bot`](https://github.com/senseikartikey/fda-medwatch-submission-bot),
which automates the FDA MedWatch consumer-report form.

## How it works

1. Launch Puppeteer (`puppeteer-extra` + `puppeteer-extra-plugin-stealth`).
2. Navigate to the reCAPTCHA challenge and click the audio button.
3. Download the `.mp3`/`.wav` clip and convert it with `ffmpeg-static`.
4. Send the audio to Google Cloud Speech-to-Text.
5. Enter the transcript and submit.

## Setup

```bash
npm install
```

You need a Google Cloud service-account key with the Speech-to-Text API enabled.
The script currently expects it at `google-cloud-key.json` in the project root
(and references a `projectId` of `project` – set both to your real values):

```js
const speechClient = new SpeechClient({
  projectId: '<your-gcp-project-id>',
  keyFilename: 'google-cloud-key.json',
});
```

## Run

```bash
node test.js
```

## ⚠️ Scope

Built for **research and for automating a form the author is authorised to submit**
(FDA MedWatch consumer reports). Solving CAPTCHAs to evade access controls on
sites you don't own violates their terms of service – don't.
