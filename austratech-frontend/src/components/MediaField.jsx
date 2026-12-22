import React, { useEffect, useRef, useState } from 'react';
import { getMedia, updateMedia, uploadMedia } from '../lib/api';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

const altFromName = name =>
  name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 200) || 'Image';

async function uploadImage(file, alt) {
  if (!TYPES.includes(file.type)) throw new Error(`${file.name}: use a JPG, PNG or WebP image.`);
  if (file.size > MAX_BYTES) throw new Error(`${file.name}: images must be 5 MB or smaller.`);
  return uploadMedia(file, (alt.trim() || altFromName(file.name)).slice(0, 200));
}

// Uploads an image for use inside the article text.
export function BodyImageButton({ onInsert, onBusy }) {
  const [alt, setAlt] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function selectFile(e) {
    const input = e.target;
    const file = input.files[0];
    input.value = '';
    if (!file) return;

    setError('');
    setUploading(true);
    onBusy(1);

    try {
      const asset = await uploadImage(file, alt);
      if (!mounted.current) return;
      onInsert(asset.id);
      setAlt('');
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
      onBusy(-1);
    }
  }

  return (
    <fieldset className="media-field">
      <legend>Add an image to the text (optional)</legend>
      <small>Click in the text where the image should go, then choose a file.</small>
      <label>
        Alt text (optional, describe the image)
        <input
          value={alt}
          maxLength={200}
          onChange={e => setAlt(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && e.preventDefault()}
        />
      </label>
      <label>
        Choose image
        <input type="file" accept={TYPES.join()} disabled={uploading} onChange={selectFile} />
      </label>
      {uploading && <p role="status">Uploading…</p>}
      {error && <div className="admin-error" role="alert">{error}</div>}
    </fieldset>
  );
}

// Uploads as soon as a file is chosen and hands the new media ID to the form.
export default function MediaField({ field, value, defaultAlt, onChange, onBusy }) {
  const { label, hint, required, multiple, max = 1 } = field;
  const ids = multiple ? value : value ? [value] : [];

  const [assets, setAssets] = useState({});
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const remember = asset => setAssets(current => ({ ...current, [asset.id]: asset }));

  // Load previews for images already saved on the entry.
  useEffect(() => {
    ids.filter(id => !assets[id]).forEach(id => {
      getMedia(id)
        .then(remember)
        .catch(e => setError(`Could not load the image preview: ${e.message}`));
    });
  }, [ids.join()]);

  async function selectFiles(e) {
    const input = e.target;
    const files = [...input.files].slice(0, multiple ? max - ids.length : 1);
    input.value = ''; // lets the same file be chosen again after an error
    if (!files.length) return;

    setError('');
    setUploading(true);
    onBusy(1);

    try {
      for (const file of files) {
        const asset = await uploadImage(file, multiple ? '' : defaultAlt);

        if (!mounted.current) return;
        remember(asset);
        onChange(current => (multiple ? [...current, asset.id] : asset.id));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
      onBusy(-1);
    }
  }

  async function saveAlt(asset) {
    if (!asset.alt.trim()) {
      setError('Alt text cannot be empty.');
      return;
    }
    try {
      await updateMedia(asset.id, { alt: asset.alt.trim() });
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <fieldset className="media-field">
      <legend>{label}{required ? ' (required)' : ' (optional)'}</legend>
      {hint && <small>{hint}</small>}

      {ids.map(id => {
        const asset = assets[id];
        return (
          <div className="media-item" key={id}>
            {asset ? <img src={asset.url} alt={asset.alt} /> : <span>Loading preview…</span>}

            {asset && (
              <label>
                Alt text
                <input
                  value={asset.alt}
                  maxLength={200}
                  onChange={e => remember({ ...asset, alt: e.target.value })}
                  onBlur={() => saveAlt(asset)}
                  onKeyDown={e => e.key === 'Enter' && e.preventDefault()}
                />
              </label>
            )}

            <button
              type="button"
              className="button"
              onClick={() => onChange(current => (multiple ? current.filter(x => x !== id) : ''))}
            >
              Remove
            </button>
          </div>
        );
      })}

      {(!multiple || ids.length < max) && (
        <label>
          {multiple ? 'Add images' : ids.length ? 'Replace image' : 'Choose image'}
          <input
            type="file"
            accept={TYPES.join()}
            multiple={multiple}
            disabled={uploading}
            onChange={selectFiles}
          />
        </label>
      )}

      {uploading && <p role="status">Uploading…</p>}
      {error && <div className="admin-error" role="alert">{error}</div>}
    </fieldset>
  );
}













































































// import React, { useEffect, useRef, useState } from 'react';
// import { getMedia, updateMedia, uploadMedia } from '../lib/api';

// const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// const MAX_BYTES = 5 * 1024 * 1024;

// const altFromName = name =>
//   name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 200) || 'Image';

// async function uploadImage(file, alt) {
//   if (!TYPES.includes(file.type)) throw new Error(`${file.name}: use a JPG, PNG or WebP image.`);
//   if (file.size > MAX_BYTES) throw new Error(`${file.name}: images must be 5 MB or smaller.`);
//   return uploadMedia(file, (alt.trim() || altFromName(file.name)).slice(0, 200));
// }

// // Uploads an image for use inside the article text.
// export function BodyImageButton({ onInsert, onBusy }) {
//   const [alt, setAlt] = useState('');
//   const [uploading, setUploading] = useState(false);
//   const [error, setError] = useState('');
//   const mounted = useRef(true);

//   useEffect(() => {
//     mounted.current = true;
//     return () => { mounted.current = false; };
//   }, []);

//   async function selectFile(e) {
//     const input = e.target;
//     const file = input.files[0];
//     input.value = '';
//     if (!file) return;

//     setError('');
//     setUploading(true);
//     onBusy(1);

//     try {
//       const asset = await uploadImage(file, alt);
//       if (!mounted.current) return;
//       onInsert(asset.id);
//       setAlt('');
//     } catch (err) {
//       setError(err.message);
//     } finally {
//       setUploading(false);
//       onBusy(-1);
//     }
//   }

//   return (
//     <fieldset className="media-field">
//       <legend>Add an image to the text</legend>
//       <small>Click in the text where the image should go, then choose a file.</small>
//       <label>
//         Alt text (describe the image)
//         <input
//           value={alt}
//           maxLength={200}
//           onChange={e => setAlt(e.target.value)}
//           onKeyDown={e => e.key === 'Enter' && e.preventDefault()}
//         />
//       </label>
//       <label>
//         Choose image
//         <input type="file" accept={TYPES.join()} disabled={uploading} onChange={selectFile} />
//       </label>
//       {uploading && <p role="status">Uploading…</p>}
//       {error && <div className="admin-error" role="alert">{error}</div>}
//     </fieldset>
//   );
// }

// // Uploads as soon as a file is chosen and hands the new media ID to the form.
// export default function MediaField({ field, value, defaultAlt, onChange, onBusy }) {
//   const { label, hint, required, multiple, max = 1 } = field;
//   const ids = multiple ? value : value ? [value] : [];

//   const [assets, setAssets] = useState({});
//   const [uploading, setUploading] = useState(false);
//   const [error, setError] = useState('');
//   const mounted = useRef(true);

//   useEffect(() => {
//     mounted.current = true;
//     return () => { mounted.current = false; };
//   }, []);

//   const remember = asset => setAssets(current => ({ ...current, [asset.id]: asset }));

//   // Load previews for images already saved on the entry.
//   useEffect(() => {
//     ids.filter(id => !assets[id]).forEach(id => {
//       getMedia(id)
//         .then(remember)
//         .catch(e => setError(`Could not load the image preview: ${e.message}`));
//     });
//   }, [ids.join()]);

//   async function selectFiles(e) {
//     const input = e.target;
//     const files = [...input.files].slice(0, multiple ? max - ids.length : 1);
//     input.value = ''; // lets the same file be chosen again after an error
//     if (!files.length) return;

//     setError('');
//     setUploading(true);
//     onBusy(1);

//     try {
//       for (const file of files) {
//         const asset = await uploadImage(file, multiple ? '' : defaultAlt);

//         if (!mounted.current) return;
//         remember(asset);
//         onChange(current => (multiple ? [...current, asset.id] : asset.id));
//       }
//     } catch (err) {
//       setError(err.message);
//     } finally {
//       setUploading(false);
//       onBusy(-1);
//     }
//   }

//   async function saveAlt(asset) {
//     if (!asset.alt.trim()) {
//       setError('Alt text cannot be empty.');
//       return;
//     }
//     try {
//       await updateMedia(asset.id, { alt: asset.alt.trim() });
//       setError('');
//     } catch (err) {
//       setError(err.message);
//     }
//   }

//   return (
//     <fieldset className="media-field">
//       <legend>{label}{required ? ' (required)' : ''}</legend>
//       {hint && <small>{hint}</small>}

//       {ids.map(id => {
//         const asset = assets[id];
//         return (
//           <div className="media-item" key={id}>
//             {asset ? <img src={asset.url} alt={asset.alt} /> : <span>Loading preview…</span>}

//             {asset && (
//               <label>
//                 Alt text
//                 <input
//                   value={asset.alt}
//                   maxLength={200}
//                   onChange={e => remember({ ...asset, alt: e.target.value })}
//                   onBlur={() => saveAlt(asset)}
//                   onKeyDown={e => e.key === 'Enter' && e.preventDefault()}
//                 />
//               </label>
//             )}

//             <button
//               type="button"
//               className="button"
//               onClick={() => onChange(current => (multiple ? current.filter(x => x !== id) : ''))}
//             >
//               Remove
//             </button>
//           </div>
//         );
//       })}

//       {(!multiple || ids.length < max) && (
//         <label>
//           {multiple ? 'Add images' : ids.length ? 'Replace image' : 'Choose image'}
//           <input
//             type="file"
//             accept={TYPES.join()}
//             multiple={multiple}
//             disabled={uploading}
//             onChange={selectFiles}
//           />
//         </label>
//       )}

//       {uploading && <p role="status">Uploading…</p>}
//       {error && <div className="admin-error" role="alert">{error}</div>}
//     </fieldset>
//   );
// }
