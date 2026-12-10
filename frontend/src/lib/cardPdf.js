export async function cardFrameToPdf(frame) {
  const image = await createImageBitmap(frame);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  image.close();
  const jpeg = await new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('The card frame could not be encoded.'));
    }, 'image/jpeg', 0.95);
  });

  const { width, height } = canvas;
  const pageWidth = width * 0.75;
  const pageHeight = height * 0.75;
  const draw = `q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Frame Do\nQ\n`;
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Frame 4 0 R >> >> /Contents 5 0 R >>`],
    [
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`,
      jpeg,
      '\nendstream',
    ],
    [`<< /Length ${draw.length} >>\nstream\n${draw}endstream`],
  ];
  const parts = ['%PDF-1.4\n'];
  const offsets = [];
  let length = parts[0].length;
  objects.forEach((object, index) => {
    offsets.push(length);
    const entry = [`${index + 1} 0 obj\n`, ...object, '\nendobj\n'];
    parts.push(...entry);
    entry.forEach((part) => { length += typeof part === 'string' ? part.length : part.size; });
  });

  parts.push(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`
  );
  return new Blob(parts, { type: 'application/pdf' });
}
