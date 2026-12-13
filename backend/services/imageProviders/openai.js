'use strict';

// OpenAI Image API (GPT image models).
//   text only:        POST /v1/images/generations  (JSON)
//   with a reference: POST /v1/images/edits        (multipart, field image[])
// GPT image models always answer with base64 (data[0].b64_json). Sizes: 1024x1024, 1024x1536, 1536x1024.
const { send, noImage } = require('./common');

const sizeFor = (ratio) => (ratio > 1.15 ? '1536x1024' : ratio < 0.87 ? '1024x1536' : '1024x1024');

module.exports = {
  id: 'openai',
  referenceByDefault: true,
  async generate({ model, prompt, reference, width, height, key, timeoutMs, fetchImpl }) {
    const size = sizeFor(width / height);
    const common = { model, prompt, size, n: '1', quality: 'medium', output_format: 'jpeg' };
    let json;
    if (reference) {
      const form = new FormData();
      Object.entries(common).forEach(([name, value]) => form.append(name, value));
      form.append('image[]', new Blob([reference.buffer], { type: reference.mime }), 'reference.png');
      json = await send('openai', 'https://api.openai.com/v1/images/edits', { headers: { Authorization: `Bearer ${key}` }, body: form, timeoutMs, fetchImpl });
    } else {
      json = await send('openai', 'https://api.openai.com/v1/images/generations', {
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...common, n: 1 }), timeoutMs, fetchImpl,
      });
    }
    const encoded = json?.data?.[0]?.b64_json;
    if (!encoded) throw noImage('openai');
    return Buffer.from(encoded, 'base64');
  },
};
