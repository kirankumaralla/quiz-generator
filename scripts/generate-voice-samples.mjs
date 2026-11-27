import fs from 'node:fs/promises';
import path from 'node:path';
import OpenAI from 'openai';

const OUTPUT_DIR = path.resolve('public/audio/voice-samples');
const TTS_PROVIDER = (process.env.TTS_PROVIDER ?? 'kokoro').toLowerCase();
const TEXT = 'Final round. No pressure. Name the answer before the timer hits zero!';

async function main() {
  if (TTS_PROVIDER === 'kokoro') {
    const { KokoroTTS } = await import('kokoro-js');
    const tts = await KokoroTTS.from_pretrained(
      process.env.KOKORO_MODEL ?? 'onnx-community/Kokoro-82M-v1.0-ONNX',
      {
        dtype: process.env.KOKORO_DTYPE ?? 'q8',
        device: process.env.KOKORO_DEVICE ?? 'cpu',
      },
    );
    const voices = Object.entries(tts.voices);
    if (!voices.length) throw new Error('Kokoro returned no built-in voices.');

    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    const voiceCatalog = [];

    for (const [voice, details] of voices) {
      const outFile = path.join(OUTPUT_DIR, `kokoro-${voice}.wav`);
      console.log(`Generating Kokoro voice ${voice}...`);
      const audio = await tts.generate(TEXT, {
        voice,
        speed: Number(process.env.KOKORO_SPEED ?? '1.1'),
      });
      await audio.save(outFile);
      voiceCatalog.push({ id: voice, ...details, sample: path.basename(outFile) });
    }

    await fs.writeFile(
      path.join(OUTPUT_DIR, 'kokoro-voices.json'),
      JSON.stringify(voiceCatalog, null, 2),
    );
    console.log(`✅ Generated ${voices.length} Kokoro voice samples in ${OUTPUT_DIR}`);
    return;
  }
  if (TTS_PROVIDER !== 'openai') {
    throw new Error(`Unsupported TTS_PROVIDER "${TTS_PROVIDER}". Use "openai" or "kokoro".`);
  }

  {
    if (!process.env.OPENAI_API_KEY) throw new Error('Missing OPENAI_API_KEY');
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const voices = ['alloy', 'ash', 'coral', 'echo', 'onyx', 'nova', 'sage', 'shimmer'];
    await fs.mkdir(OUTPUT_DIR, { recursive: true });

    for (const voice of voices) {
      const outFile = path.join(OUTPUT_DIR, `${voice}.mp3`);
      console.log(`Generating ${TTS_PROVIDER}/${voice}...`);
      const response = await openai.audio.speech.create({
        model: 'tts-1-hd',
        voice,
        input: TEXT,
        speed: 1.12,
        response_format: 'mp3',
      });
      await fs.writeFile(outFile, Buffer.from(await response.arrayBuffer()));
    }
  }

  console.log(`Voice samples ready in ${OUTPUT_DIR}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
