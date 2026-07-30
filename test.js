const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const fs = require('fs');
const { SpeechClient } = require('@google-cloud/speech');
const axios = require('axios');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');

// Configure puppeteer
puppeteer.use(StealthPlugin());
ffmpeg.setFfmpegPath(ffmpegStatic);

// Helper function for delay
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  let browser;
  try {
    // Initialize Google Speech client
    const speechClient = new SpeechClient({
      projectId: 'project',
      keyFilename: 'google-cloud-key.json'
    });

    browser = await puppeteer.launch({
      headless: false,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--window-size=1366,768'
      ],
      timeout: 60000
    });

    const page = await browser.newPage();

    // Set realistic fingerprints
    await page.setViewport({ width: 1366, height: 768 });
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36');

    // Navigation with enhanced error handling
    try {
      await page.goto('https://www.google.com/recaptcha/api2/demo', { 
        waitUntil: 'networkidle2',
        timeout: 60000
      });
    } catch (err) {
      throw new Error(`Failed to load page: ${err.message}`);
    }

    // reCAPTCHA handling with multiple attempts
    let captchaSolved = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        console.log(`Attempt ${attempt} to solve reCAPTCHA...`);

        // Wait for reCAPTCHA iframe first
        await page.waitForSelector('iframe[src*="recaptcha/api2/anchor"]', { timeout: 10000 });
        
        // Get the recaptcha iframe
        const recaptchaFrame = page.frames().find(f => f.url().includes('recaptcha/api2/anchor'));
        if (!recaptchaFrame) throw new Error('reCAPTCHA iframe not found');

        // Click the checkbox within the iframe
        await recaptchaFrame.waitForSelector('#recaptcha-anchor', { visible: true, timeout: 10000 });
        await recaptchaFrame.click('#recaptcha-anchor');
        console.log('Clicked reCAPTCHA checkbox');

        // Handle audio challenge if it appears
        try {
          await page.waitForSelector('iframe[src*="recaptcha/api2/bframe"]', { timeout: 5000 });
          console.log('Audio challenge detected - solving...');
          await solveAudioChallenge(page, speechClient);
        } catch (e) {
          console.log('No audio challenge appeared:', e.message);
        }

        // Verify completion within the iframe
        await recaptchaFrame.waitForFunction(() => {
          const checkbox = document.querySelector('#recaptcha-anchor');
          return checkbox && checkbox.getAttribute('aria-checked') === 'true';
        }, { timeout: 10000 });

        console.log('CAPTCHA successfully solved!');
        captchaSolved = true;
        break;
      } catch (err) {
        console.error(`Attempt ${attempt} failed:`, err.message);
        if (attempt < 3) {
          await delay(3000); // Use our delay function instead of waitForTimeout
        }
      }
    }

    if (!captchaSolved) {
      throw new Error('Failed to solve CAPTCHA after 3 attempts');
    }

    // Optional: Submit the demo form
    await page.click('#recaptcha-demo-submit');
    await delay(3000);
    
    await browser.close();
  } catch (error) {
    console.error('Fatal error:', error);
    if (browser) await browser.close();
    process.exit(1);
  }
}

async function solveAudioChallenge(page, speechClient) {
  let audioPath, flacPath;
  try {
    console.log('Starting audio challenge solution...');
    
    // Wait for and switch to challenge iframe
    await page.waitForSelector('iframe[src*="recaptcha/api2/bframe"]', { timeout: 10000 });
    const challengeFrame = page.frames().find(f => f.url().includes('recaptcha/api2/bframe'));
    if (!challengeFrame) throw new Error('Challenge iframe not found');

    // Click audio challenge button
    await challengeFrame.waitForSelector('#recaptcha-audio-button', { visible: true, timeout: 10000 });
    await challengeFrame.click('#recaptcha-audio-button');
    await delay(2000);

    // Get audio URL with error handling
    const audioUrl = await challengeFrame.evaluate(() => {
      const audioSrc = document.getElementById('audio-source');
      if (!audioSrc) throw new Error('Audio source element not found');
      return audioSrc.src;
    });
    console.log('Downloading audio from:', audioUrl);

    // Download audio file with timeout
    audioPath = 'captcha.mp3';
    const writer = fs.createWriteStream(audioPath);
    const audioResponse = await axios({
      method: 'get',
      url: audioUrl,
      responseType: 'stream',
      timeout: 15000
    });
    audioResponse.data.pipe(writer);

    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
      setTimeout(() => reject(new Error('Audio download timeout')), 20000);
    });

    // Convert to FLAC with error handling
    flacPath = 'captcha.flac';
    await new Promise((resolve, reject) => {
      ffmpeg(audioPath)
        .toFormat('flac')
        .audioChannels(1)
        .audioFrequency(16000)
        .on('error', reject)
        .on('end', resolve)
        .save(flacPath);
    });

    // Read audio file
    const audioFile = fs.readFileSync(flacPath);
    const audioBytes = audioFile.toString('base64');

    // Speech recognition request
    const [recognitionResponse] = await speechClient.recognize({
      audio: { content: audioBytes },
      config: {
        encoding: 'FLAC',
        sampleRateHertz: 16000,
        languageCode: 'en-US',
        model: 'video',
        useEnhanced: true,
      },
    });

    console.log('Speech recognition results:', recognitionResponse.results);
    
    const transcription = recognitionResponse.results
      .map(result => result.alternatives[0].transcript)
      .join(' ')
      .replace(/\D+/g, '')
      .trim();

    console.log('Recognized numbers:', transcription);

    if (!transcription) throw new Error('No numbers recognized in audio');

    // Submit solution
    await challengeFrame.type('#audio-response', transcription, { delay: 50 });
    await challengeFrame.click('#recaptcha-verify-button');
    await delay(2000);

    return transcription;
  } catch (error) {
    throw error;
  } finally {
    // Cleanup files if they exist
    if (audioPath && fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
    if (flacPath && fs.existsSync(flacPath)) fs.unlinkSync(flacPath);
  }
}

// Start the script
main();