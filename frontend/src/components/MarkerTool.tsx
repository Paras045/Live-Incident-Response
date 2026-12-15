import { useState, useCallback, useRef, useEffect } from 'react';
import * as Cesium from 'cesium';
import { useIncidentStore } from '../store/incident.store';
import { addMarker as apiAddMarker, removeMarker as apiRemoveMarker } from '../api/client';
import { viewerRef } from './CesiumMap';
import { computeFreshness, type FreshnessState } from '@cockpit/protocol';
import { FEATURE4_TESTIDS } from '../testids';
import { useOfflineQueue } from '../hooks/useOfflineQueue';

interface MarkerToolProps {
  participantId: string | null;
}

export function MarkerTool({ participantId }: MarkerToolProps): JSX.Element | null {
  if (!participantId) return null;

  const { token, sessionKey, markers, addMarker, removeMarker: removeMarkerStore } = useIncidentStore();
  const { isOnline, enqueue, processQueue } = useOfflineQueue();
  const [placing, setPlacing] = useState(false);
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const handlerRef = useRef<Cesium.ScreenSpaceEventHandler | null>(null);
  const entitiesRef = useRef<Cesium.Entity[]>([]);
  const viewer = viewerRef.current;

  const clearEntities = () => {
    if (!viewer) return;
    for (const entity of entitiesRef.current) {
      viewer.entities.remove(entity);
    }
    entitiesRef.current = [];
  };

  const disableCesiumControls = useCallback(() => {
    if (!viewer) return;
    viewer.scene.screenSpaceCameraController.enableZoom = false;
    viewer.scene.screenSpaceCameraController.enableTilt = false;
    viewer.scene.screenSpaceCameraController.enableRotate = false;
  }, [viewer]);

  const restoreCesiumControls = useCallback(() => {
    if (!viewer) return;
    viewer.scene.screenSpaceCameraController.enableZoom = true;
    viewer.scene.screenSpaceCameraController.enableTilt = true;
    viewer.scene.screenSpaceCameraController.enableRotate = true;
  }, [viewer]);

  const startPlacing = useCallback(() => {
    if (!viewer) return;
    setPlacing(true);
    setLabel('');
    setError('');
    disableCesiumControls();

    handlerRef.current = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handlerRef.current.setInputAction((movement: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      const cartesian = viewer.scene.camera.pickEllipsoid(movement.position, viewer.scene.globe.ellipsoid);
      if (!cartesian) return;
      const carto = viewer.scene.globe.ellipsoid.cartesianToCartographic(cartesian);
      const lon = Cesium.Math.toDegrees(carto.longitude);
      const lat = Cesium.Math.toDegrees(carto.latitude);

      setError('');
      // Show preview marker
      const entity = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat, 10),
        billboard: { image: 'assets/markers/person.svg', width: 28, height: 28, verticalOrigin: Cesium.VerticalOrigin.BOTTOM, color: Cesium.Color.YELLOW },
        label: { text: 'Click to confirm', font: '12px Inter, sans-serif', fillColor: Cesium.Color.YELLOW, outlineColor: Cesium.Color.BLACK, outlineWidth: 2, pixelOffset: new Cesium.Cartesian2(0, -30), disableDepthTestDistance: Number.POSITIVE_INFINITY },
      });
      entitiesRef.current.push(entity);
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }, [viewer, disableCesiumControls]);

  const confirmPlacement = useCallback(async (lon: number, lat: number) => {
    if (!token || !sessionKey || !label.trim()) {
      setError('Label is required');
      return;
    }
    if (label.length > 50) {
      setError('Label max 50 characters');
      return;
    }

    const updateId = crypto.randomUUID();
    const trimLabel = label.trim();

    const tryAdd = async () => {
      if (isOnline && token && sessionKey) {
        await apiAddMarker(token, [lon, lat], trimLabel, updateId, sessionKey);
      } else {
        // Queue for later
        enqueue({
          type: 'marker',
          payload: { action: 'add', lon, lat, label: trimLabel },
          updateId,
        });
      }
    };

    try {
      await tryAdd();
      setPlacing(false);
      restoreCesiumControls();
      if (handlerRef.current) {
        handlerRef.current.destroy();
        handlerRef.current = null;
      }
      clearEntities();
      setLabel('');
    } catch (err: any) {
      setError(err?.message ?? 'Failed to add marker');
    }
  }, [token, sessionKey, label, restoreCesiumControls, isOnline, enqueue]);

  const cancelPlacement = useCallback(() => {
    setPlacing(false);
    restoreCesiumControls();
    if (handlerRef.current) {
      handlerRef.current.destroy();
      handlerRef.current = null;
    }
    clearEntities();
    setLabel('');
    setError('');
  }, [restoreCesiumControls, clearEntities]);

  // Handle click during placement
  useEffect(() => {
    if (!placing || !handlerRef.current || !viewer) return;

    const pickHandler = (movement: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      const cartesian = viewer.scene.camera.pickEllipsoid(movement.position, viewer.scene.globe.ellipsoid);
      if (!cartesian) return;
      const carto = viewer.scene.globe.ellipsoid.cartesianToCartographic(cartesian);
      const lon = Cesium.Math.toDegrees(carto.longitude);
      const lat = Cesium.Math.toDegrees(carto.latitude);
      confirmPlacement(lon, lat);
    };

    handlerRef.current.setInputAction(pickHandler, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    return () => {
      handlerRef.current?.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_CLICK);
    };
  }, [placing, confirmPlacement, viewer]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (handlerRef.current) {
        handlerRef.current.destroy();
      }
      restoreCesiumControls();
      clearEntities();
    };
  }, [restoreCesiumControls, clearEntities]);

  // My markers (for delete buttons)
  const myMarkers = markers.filter(m => m.authorId === participantId);

  // Freshness colors
  const freshnessColors: Record<FreshnessState, string> = {
    Live: '#4ade80',
    Delayed: '#facc15',
    Stale: '#fb923c',
    Disconnected: '#f87171',
    Unavailable: '#6b7280',
  };

  const handleDeleteMarker = async (markerId: string) => {
    const updateId = crypto.randomUUID();

    const tryDelete = async () => {
      if (isOnline && token && sessionKey) {
        await apiRemoveMarker(token, markerId, sessionKey, updateId);
      } else {
        // Queue for later
        enqueue({
          type: 'marker',
          payload: { action: 'remove', id: markerId },
          updateId,
        });
      }
    };

    try {
      await tryDelete();
    } catch (err: any) {
      console.error('Failed to delete marker:', err);
    }
  };

  // Process offline queue when online
  useEffect(() => {
    const process = async () => {
      await processQueue(async (action) => {
        if (action.type === 'marker') {
          const { action: markerAction, ...payload } = action.payload;
          if (markerAction === 'add' && action.payload.lon !== undefined && action.payload.lat !== undefined) {
            await apiAddMarker(token || '', [action.payload.lon, action.payload.lat], action.payload.label, action.updateId, sessionKey || '');
          } else if (markerAction === 'remove' && action.payload.id) {
            await apiRemoveMarker(token || '', action.payload.id, sessionKey || '', action.updateId);
          }
        }
      });
    };

    if (isOnline) {
      process();
    }
  }, [isOnline, processQueue, token, sessionKey]);

  return (
    <div className="marker-tool" data-testid={FEATURE4_TESTIDS.markerTool} style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '8px', background: 'var(--bg-level-1)', borderRadius: '8px', border: '1px solid var(--outline-primary)', minWidth: '240px' }}>
      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn ${placing ? 'btn-danger' : 'btn-primary'}`}
          onClick={placing ? cancelPlacement : startPlacing}
          style={{ fontSize: '12px', flex: 1 }}
          data-testid={placing ? FEATURE4_TESTIDS.markerCancelBtn : FEATURE4_TESTIDS.markerPlaceBtn}
        >
          {placing ? 'Cancel' : '➕ Add Marker'}
        </button>
      </div>

      {placing && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Marker label (max 50 chars)"
            maxLength={50}
            style={{ fontSize: '12px', padding: '6px 8px', borderRadius: '4px', border: '1px solid var(--outline-primary)', background: 'var(--bg)', color: 'var(--text)' }}
            data-testid={FEATURE4_TESTIDS.markerLabelInput}
            autoFocus
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {}}
            data-testid={FEATURE4_TESTIDS.markerPlaceBtn}
            style={{ fontSize: '12px' }}
            disabled={!label.trim()}
          >
            Click on map to place marker
          </button>
          {error && <div style={{ color: 'var(--error)', fontSize: '11px' }}>{error}</div>}
        </div>
      )}

      {myMarkers.length > 0 && (
        <div style={{ borderTop: '1px solid var(--outline-primary)', paddingTop: '8px', marginTop: '4px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-2)', marginBottom: '4px' }}>Your Markers ({myMarkers.length})</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '150px', overflow: 'auto' }}>
            {myMarkers.map((marker) => {
              const now = Date.now();
              const freshness = computeFreshness(marker.createdAt, now);
              const freshnessColor = freshnessColors[freshness];
              return (
                <div key={marker.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 8px', background: 'var(--bg)', borderRadius: '6px', border: '1px solid var(--outline-primary)' }} data-testid={FEATURE4_TESTIDS.markerListItem(marker.id)}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: freshnessColor, flexShrink: 0 }} title={freshness} />
                  <span style={{ fontSize: '12px', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{marker.label}</span>
                  <span style={{ fontSize: '10px', color: 'var(--text-3)' }}>{new Date(marker.createdAt).toLocaleTimeString()}</span>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => handleDeleteMarker(marker.id)}
                    style={{ fontSize: '10px', padding: '2px 6px' }}
                    data-testid={FEATURE4_TESTIDS.markerDelete(marker.id)}
                    title="Delete marker"
                  >
                    🗑️
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}