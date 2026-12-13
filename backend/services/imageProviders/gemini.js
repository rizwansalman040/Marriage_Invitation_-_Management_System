'use strict';

// Gemini API (Nano Banana image models). POST /v1/models/{model}:generateContent with x-goog-api-key.
// A reference image is sent as an inline_data part next to the text prompt; the image comes back as
// an inline data part in candidates[0].content.parts.
const { send, noImage, closestRatio } = require('./common');

module.exports = {
  id: 'gemini',
  referenceByDefault: true,
  async generate({ model, prompt, reference, width, height, key, timeoutMs, fetchImpl }) {
    const parts = [{ text: prompt }];
    if (reference) parts.push({ inline_data: { mime_type: reference.mime, data: reference.buffer.toString('base64') } });
    const json = await send('gemini', `https://generativelanguage.googleapis.com/v1/models/${encodeURIComponent(model)}:generateContent`, {
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: closestRatio(width, height) } },
      }),
      timeoutMs, fetchImpl,
    });
    const responseParts = json?.candidates?.[0]?.content?.parts || [];
    const image = responseParts.map((part) => part.inlineData || part.inline_data).find((data) => data?.data);
    if (!image) throw noImage('gemini');
    return Buffer.from(image.data, 'base64');
  },
};
