const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { synthesizeOne } = require('../server/services/tts');
const { generateTalkingHead } = require('../server/services/talking-head');

const OUT_DIR = path.join(__dirname, '..', 'output');
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

async function run() {
  console.log('🎙️ Generating Speech via TTS...');
  const text = "Hello. I am Supreme Pangat Condaya Mailed Molina. Today, we are presenting the Cordillera Climate Resilience Program. This initiative secures reforestation of the muyong woodlots, protects headwater basins, and deploys small community-owned run-of-river permanent magnet generators to power irrigation pumping and cold storage without impounding rivers. This is our path to self-reliance, climate resilience, and sovereignty.";
  const voice = 'en-US-DavisNeural'; 
  const characterId = 'alloy'; 
  const apiKey = process.env.OPENAI_API_KEY || '';
  
  const audioPath = path.join(OUT_DIR, 'speech_molina.mp3');
  
  const ttsRes = await synthesizeOne(text, voice, audioPath, apiKey, characterId);
  console.log('✅ TTS generated successfully via:', ttsRes.engine);
  
  console.log('🎬 Generating Talking Head Video via wav2lip...');
  const imagePath = '/Users/cheeseblockchain/Documents/ccrp_cover_image.jpg';
  const outputPath = '/Users/cheeseblockchain/Documents/Supreme_Pangat_Condaya_Mailed_Molina_PMG_Lecture.mp4';
  
  const result = await generateTalkingHead({
    url: 'http://127.0.0.1:8766',
    imagePath,
    audioPath,
    outputPath,
    width: 720,
    height: 720
  });
  
  console.log('🎉 Lip-Sync Video generated successfully!');
  console.log('   File:', result.outputPath);
}

run().catch(console.error);
