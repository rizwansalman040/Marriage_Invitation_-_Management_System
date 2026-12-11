import { useState } from 'react';

export default function PreviewImage({ failure = 'This image couldn’t load.', onError, src, ...props }) {
  const [failedSrc, setFailedSrc] = useState(null);
  if (failedSrc === src) {
    return (
      <span role="alert" className="relative z-10 block rounded bg-red-50 px-2 py-1 text-sm text-red-800">
        {failure}
      </span>
    );
  }
  return <img {...props} src={src} onError={(event) => {
    setFailedSrc(src);
    onError?.(event);
  }} />;
}
