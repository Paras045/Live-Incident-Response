import { useState, useCallback, useRef, useEffect } from 'react';
import { useIncidentStore } from '../store/incident.store';
import { addPhoto as apiAddPhoto } from '../api/client';
import { FEATURE4_TESTIDS } from '../testids';
import { useOfflineQueue } from '../hooks/useOfflineQueue';

interface PhotoToolProps {
  participantId: string | null;
}

export function PhotoTool({ participantId }: PhotoToolProps): JSX.Element | null {
  if (!participantId) return null;

  const { token, sessionKey } = useIncidentStore();
  const { isOnline, enqueue, processQueue } = useOfflineQueue();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [useMapLocation, setUseMapLocation] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Compress image to max 600px and convert to base64 data URL
  // Returns both dataUrl and thumbnailUrl
  const compressImage = useCallback((file: File): Promise<{ dataUrl: string; thumbnailUrl: string }> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      img.onload = () => {
        try {
          const maxSize = 600;
          let { width, height } = img;

          if (width > maxSize || height > maxSize) {
            if (width > height) {
              height = Math.round((height * maxSize) / width);
              width = maxSize;
            } else {
              width = Math.round((width * maxSize) / height);
              height = maxSize;
            }
          }

          canvas.width = width;
          canvas.height = height;
          ctx?.drawImage(img, 0, 0, width, height);

          // Determine quality based on file size - target ~200KB max
          let quality = 0.8;
          let dataUrl = canvas.toDataURL('image/jpeg', quality);

          // If still too large, reduce quality further
          while (dataUrl.length > 200000 && quality > 0.3) {
            quality -= 0.1;
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }

          // Create thumbnail (150px max)
          const thumbCanvas = document.createElement('canvas');
          const thumbCtx = thumbCanvas.getContext('2d');
          const thumbMax = 150;
          let tWidth = width;
          let tHeight = height;
          if (tWidth > thumbMax || tHeight > thumbMax) {
            if (tWidth > tHeight) {
              tHeight = Math.round((tHeight * thumbMax) / tWidth);
              tWidth = thumbMax;
            } else {
              tWidth = Math.round((tWidth * thumbMax) / tHeight);
              tHeight = thumbMax;
            }
          }
          thumbCanvas.width = tWidth;
          thumbCanvas.height = tHeight;
          thumbCtx?.drawImage(img, 0, 0, tWidth, tHeight);
          const thumbnailUrl = thumbCanvas.toDataURL('image/jpeg', 0.6);

          resolve({ dataUrl, thumbnailUrl });
        } catch (err) {
          reject(err);
        }
      };

      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = URL.createObjectURL(file);
    });
  }, []);

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select an image file');
      return;
    }

    setError('');
    setSelectedFile(file);
    setPreview(URL.createObjectURL(file));
    setSuccess(false);
  }, []);

  const handleCapturePhoto = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleRemovePhoto = useCallback(() => {
    setSelectedFile(null);
    setPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setError('');
    setSuccess(false);
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!selectedFile || !token || !sessionKey) return;

    setIsCompressing(true);
    setError('');

    try {
      const { dataUrl, thumbnailUrl } = await compressImage(selectedFile);
      const updateId = crypto.randomUUID();

      // Get current map center if using map location
      let latitude: number | undefined;
      let longitude: number | undefined;
      if (useMapLocation) {
        // Try to get from Cesium viewer - this would be available via window.__incidentState
        const incidentState = (window as any).__incidentState;
        if (incidentState?.viewer?.camera) {
          const cartographic = incidentState.viewer.camera.positionCartographic;
          if (cartographic) {
            latitude = cartographic.latitude * 180 / Math.PI;
            longitude = cartographic.longitude * 180 / Math.PI;
          }
        }
      }

      const tryUpload = async () => {
        if (isOnline && token && sessionKey) {
          await apiAddPhoto(token, dataUrl, thumbnailUrl, updateId, sessionKey, latitude, longitude);
        } else {
          // Queue for later
          enqueue({
            type: 'photo',
            payload: { dataUrl, thumbnailUrl, latitude, longitude },
            updateId,
          });
        }
      };

      await tryUpload();
      setSuccess(true);
      setTimeout(() => {
        if (fileInputRef.current) fileInputRef.current.value = '';
        setSelectedFile(null);
        setPreview(null);
        setSuccess(false);
      }, 2000);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to upload photo');
    } finally {
      setIsCompressing(false);
    }
  }, [selectedFile, token, sessionKey, useMapLocation, compressImage, isOnline, enqueue]);

  // Process offline queue when online
  useEffect(() => {
    const process = async () => {
      await processQueue(async (action) => {
        if (action.type === 'photo' && token && sessionKey) {
          await apiAddPhoto(
            token,
            action.payload.dataUrl,
            action.payload.thumbnailUrl,
            action.updateId,
            sessionKey,
            action.payload.latitude,
            action.payload.longitude
          );
        }
      });
    };

    if (isOnline) {
      process();
    }
  }, [isOnline, processQueue, token, sessionKey]);

  return (
    <div className="photo-tool" data-testid={FEATURE4_TESTIDS.photoTool} style={{ padding: '12px', background: 'var(--bg-level-1)', borderRadius: '8px', border: '1px solid var(--outline-primary)' }}>
      <h3 style={{ margin: '0 0 12px', fontSize: '14px', fontWeight: 600 }}>Photo</h3>

      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        capture="environment"
        onChange={handleFileSelect}
        style={{ display: 'none' }}
        data-testid={FEATURE4_TESTIDS.photoInput}
      />

      {!selectedFile ? (
        <button
          type="button"
          onClick={handleCapturePhoto}
          className="btn btn-primary"
          style={{ width: '100%', padding: '14px', fontSize: '13px' }}
          data-testid={FEATURE4_TESTIDS.photoCaptureBtn}
        >
          📷 Capture Photo
        </button>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {/* Preview */}
          <div style={{ position: 'relative', aspectRatio: '4/3', borderRadius: '8px', overflow: 'hidden', background: 'var(--bg)' }}>
            <img
              src={preview ?? undefined}
              alt="Photo preview"
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              data-testid={FEATURE4_TESTIDS.photoPreview}
            />
            <button
              type="button"
              onClick={handleRemovePhoto}
              style={{
                position: 'absolute',
                top: '6px',
                right: '6px',
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                background: 'rgba(0,0,0,0.6)',
                color: 'white',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '14px',
              }}
              data-testid={FEATURE4_TESTIDS.photoRemoveBtn}
            >
              ✕
            </button>
          </div>

          {/* Map location toggle */}
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-2)' }}>
            <input
              type="checkbox"
              checked={useMapLocation}
              onChange={(e) => setUseMapLocation(e.target.checked)}
              style={{ width: '16px', height: '16px', accentColor: 'var(--accent)' }}
              data-testid={FEATURE4_TESTIDS.photoMapLocationCheckbox}
            />
            Attach map location (current camera position)
          </label>

          {/* Actions */}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={handleRemovePhoto}
              className="btn btn-ghost"
              style={{ flex: 1, padding: '10px' }}
              data-testid={FEATURE4_TESTIDS.photoCancelBtn}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="btn btn-primary"
              disabled={isCompressing}
              style={{ flex: 1, padding: '10px' }}
              data-testid={FEATURE4_TESTIDS.photoUploadBtn}
            >
              {isCompressing ? 'Compressing...' : 'Upload Photo'}
            </button>
          </div>

          {error && <div style={{ color: 'var(--error)', fontSize: '11px' }}>{error}</div>}
          {success && <div style={{ color: 'var(--success)', fontSize: '11px' }}>Photo uploaded!</div>}
        </div>
      )}
    </div>
  );
}