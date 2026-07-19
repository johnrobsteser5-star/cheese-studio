/**
 * Curated narrator voices for the Audio Narrator picker.
 * IDs are Microsoft edge-tts neural voice names (free, high quality).
 * The TTS layer also maps these to macOS `say` / OpenAI when edge-tts is offline.
 */
const NARRATOR_VOICES = [
  { id: 'en-US-JennyNeural', name: 'Jenny', gender: 'female', accent: 'US', style: 'Warm, friendly' },
  { id: 'en-US-AriaNeural', name: 'Aria', gender: 'female', accent: 'US', style: 'Polished, newsreader' },
  { id: 'en-US-EmmaNeural', name: 'Emma', gender: 'female', accent: 'US', style: 'Bright, upbeat' },
  { id: 'en-US-GuyNeural', name: 'Guy', gender: 'male', accent: 'US', style: 'Deep, confident' },
  { id: 'en-US-AndrewNeural', name: 'Andrew', gender: 'male', accent: 'US', style: 'Cinematic narrator' },
  { id: 'en-US-DavisNeural', name: 'Davis', gender: 'male', accent: 'US', style: 'Calm, documentary' },
  { id: 'en-US-BrianNeural', name: 'Brian', gender: 'male', accent: 'US', style: 'Energetic, hype' },
  { id: 'en-GB-SoniaNeural', name: 'Sonia', gender: 'female', accent: 'UK', style: 'British, elegant' },
  { id: 'en-GB-RyanNeural', name: 'Ryan', gender: 'male', accent: 'UK', style: 'British, smooth' },
  { id: 'en-AU-NatashaNeural', name: 'Natasha', gender: 'female', accent: 'AU', style: 'Australian, casual' },
  { id: 'en-IN-PrabhatNeural', name: 'Prabhat', gender: 'male', accent: 'IN', style: 'Indian English' }
];

const DEFAULT_VOICE_ID = 'en-US-JennyNeural';

function isValidVoiceId(id) {
  return NARRATOR_VOICES.some((v) => v.id === id);
}

function resolveVoiceId(id) {
  return isValidVoiceId(id) ? id : DEFAULT_VOICE_ID;
}

module.exports = { NARRATOR_VOICES, DEFAULT_VOICE_ID, isValidVoiceId, resolveVoiceId };
