import { useState, useCallback, useRef, useEffect } from 'react';
import * as Cesium from 'cesium';
import { useIncidentStore } from '../store/incident.store';
import { updateArea } from '../api/client';
import { viewerRef } from './CesiumMap';

type AreaType = 'Point' | 'LineString' | 'Polygon';

interface AreaToolProps {
  isOwner: boolean;
}

export function AreaTool({ isOwner }: AreaToolProps): JSX.Element | null {
  if (!isOwner) return null;

  const { token, ownerKey, incidentArea, setIncidentArea } = useIncidentStore();
  const [mode, setMode] = useState<AreaType>('Polygon');
  const [drawing, setDrawing] = useState(false);
  const [vertices, setVertices] = useState<Array<{ lon: number; lat: number }>>([]);
  const [error, setError] = useState('');
  const handlerRef = useRef<Cesium.ScreenSpaceEventHandler | null>(null);
  const entitiesRef = useRef<Cesium.Entity[]>([]);
  const updateIdRef = useRef<string>('');
  const doubleClickZoomRef = useRef<{ enable: boolean } | null>(null);

  const viewer = viewerRef.current;

  const getMinVertices = useCallback((type: AreaType) => {
    if (type === 'Point') return 1;
    if (type === 'LineString') return 2;
    return 3; // Polygon
  }, []);

  const canFinish = vertices.length >= getMinVertices(mode);

  // Cleanup on unmount or when drawing stops
  useEffect(() => {
    return () => {
      if (handlerRef.current) {
        handlerRef.current.destroy();
        handlerRef.current = null;
      }
      // Restore double-click zoom on unmount
      if (viewer && doubleClickZoomRef.current) {
        viewer.scene.screenSpaceCameraController.enableZoom = true;
        viewer.scene.screenSpaceCameraController.enableTilt = true;
        viewer.scene.screenSpaceCameraController.enableRotate = true;
      }
      clearEntities();
    };
  }, [viewer]);

  const clearEntities = () => {
    if (!viewer) return;
    for (const entity of entitiesRef.current) {
      viewer.entities.remove(entity);
    }
    entitiesRef.current = [];
  };

  const disableCesiumDoubleClick = useCallback(() => {
    if (!viewer) return;
    // Store original state and disable camera controls that might interfere
    doubleClickZoomRef.current = {
      enable: viewer.scene.screenSpaceCameraController.enableZoom,
    };
    viewer.scene.screenSpaceCameraController.enableZoom = false;
    viewer.scene.screenSpaceCameraController.enableTilt = false;
    viewer.scene.screenSpaceCameraController.enableRotate = false;
  }, [viewer]);

  const restoreCesiumControls = useCallback(() => {
    if (!viewer || !doubleClickZoomRef.current) return;
    viewer.scene.screenSpaceCameraController.enableZoom = doubleClickZoomRef.current.enable;
    viewer.scene.screenSpaceCameraController.enableTilt = true;
    viewer.scene.screenSpaceCameraController.enableRotate = true;
    doubleClickZoomRef.current = null;
  }, [viewer]);

  const startDrawing = useCallback(() => {
    if (!viewer) return;
    setDrawing(true);
    setVertices([]);
    clearEntities();
    setError('');

    disableCesiumDoubleClick();

    handlerRef.current = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handlerRef.current.setInputAction((movement: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      const cartesian = viewer.scene.camera.pickEllipsoid(movement.position, viewer.scene.globe.ellipsoid);
      if (!cartesian) return;
      const carto = viewer.scene.globe.ellipsoid.cartesianToCartographic(cartesian);
      const lon = Cesium.Math.toDegrees(carto.longitude);
      const lat = Cesium.Math.toDegrees(carto.latitude);

      setVertices((v) => {
        const newVertices = [...v, { lon, lat }];
        // Auto-finish for Point on first click
        if (mode === 'Point' && newVertices.length === 1) {
          // Trigger finish after state update
          setTimeout(() => finishDrawing(), 0);
        }
        return newVertices;
      });
      addVertexEntity(lon, lat, vertices.length);
      if (vertices.length >= 1) updateLineEntity();
      if (mode === 'Polygon' && vertices.length >= 2) updatePolygonEntity();
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }, [viewer, mode, vertices.length, disableCesiumDoubleClick, clearEntities]);

  const addVertexEntity = (lon: number, lat: number, index: number) => {
    if (!viewer) return;
    const entity = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat),
      point: { pixelSize: 10, color: Cesium.Color.YELLOW, outlineColor: Cesium.Color.BLACK, outlineWidth: 2 },
      label: { text: `${index + 1}`, font: '12px Inter, sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 2, pixelOffset: new Cesium.Cartesian2(0, -20) },
    });
    entitiesRef.current.push(entity);
  };

  const updateLineEntity = () => {
    if (!viewer || vertices.length < 2) return;
    const positions = vertices.flatMap(v => [v.lon, v.lat, 0]);
    let entity = entitiesRef.current.find(e => e.id === 'area-line');
    if (!entity) {
      entity = viewer.entities.add({
        id: 'area-line',
        polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights(positions), width: 2, material: Cesium.Color.YELLOW },
      });
      entitiesRef.current.push(entity);
    } else {
      entity.polyline!.positions = new Cesium.ConstantProperty(Cesium.Cartesian3.fromDegreesArrayHeights(positions));
    }
  };

  const updatePolygonEntity = () => {
    if (!viewer || vertices.length < 3) return;
    const positions = vertices.flatMap(v => [v.lon, v.lat, 0]);
    const closed = [...positions, vertices[0].lon, vertices[0].lat, 0];
    let entity = entitiesRef.current.find(e => e.id === 'area-polygon');
    if (!entity) {
      entity = viewer.entities.add({
        id: 'area-polygon',
        polygon: {
          hierarchy: Cesium.Cartesian3.fromDegreesArrayHeights(closed),
          material: Cesium.Color.YELLOW.withAlpha(0.3),
          outline: true,
          outlineColor: Cesium.Color.YELLOW,
          outlineWidth: 2,
        },
      });
      entitiesRef.current.push(entity);
    } else {
      entity.polygon!.hierarchy = new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArrayHeights(closed)));
    }
  };

  const finishDrawing = useCallback(async () => {
    if (!viewer || !handlerRef.current) return;
    if (vertices.length === 0) return;
    if (mode === 'Point' && vertices.length !== 1) { setError('Point requires 1 click'); return; }
    if (mode === 'LineString' && vertices.length < 2) { setError('Line requires 2+ clicks'); return; }
    if (mode === 'Polygon' && vertices.length < 3) { setError('Polygon requires 3+ clicks'); return; }

    handlerRef.current.destroy();
    handlerRef.current = null;
    setDrawing(false);
    restoreCesiumControls();

    const coords = vertices.map(v => [v.lon, v.lat]);
    const updateId = crypto.randomUUID();
    updateIdRef.current = updateId;

    if (!token) return;

    try {
      await updateArea(token, mode, coords, updateId, ownerKey ?? undefined, 'Incident Area');
      setError('');
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save area');
    }
  }, [viewer, vertices, mode, token, ownerKey, restoreCesiumControls]);

  const cancelDrawing = useCallback(() => {
    if (handlerRef.current) {
      handlerRef.current.destroy();
      handlerRef.current = null;
    }
    setDrawing(false);
    restoreCesiumControls();
    clearEntities();
    setVertices([]);
    setError('');
  }, [restoreCesiumControls, clearEntities]);

  const clearArea = useCallback(async () => {
    if (!token || !ownerKey) return;
    const updateId = crypto.randomUUID();
    try {
      await updateArea(token, 'Point', [[0, 0]], updateId, ownerKey);
      setIncidentArea(null);
      clearEntities();
      setVertices([]);
      setError('');
    } catch (err: any) {
      setError(err?.message ?? 'Failed to clear area');
    }
  }, [token, ownerKey, setIncidentArea, clearEntities]);

  // Render current area from store
  useEffect(() => {
    if (!viewer || !incidentArea) return;
    clearEntities();
    const coords = incidentArea.coordinates;
    if (incidentArea.type === 'Point' && coords.length === 1) {
      const [lon, lat] = coords[0];
      const entity = viewer.entities.add({
        id: 'area-current',
        position: Cesium.Cartesian3.fromDegrees(lon, lat),
        billboard: { image: 'assets/markers/incident-point.svg', width: 32, height: 32, verticalOrigin: Cesium.VerticalOrigin.BOTTOM },
        label: { text: incidentArea.label ?? 'Incident', font: '14px Inter, sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 2, pixelOffset: new Cesium.Cartesian2(0, -20) },
      });
      entitiesRef.current.push(entity);
    } else if (incidentArea.type === 'LineString') {
      const positions = coords.flatMap(c => [c[0], c[1], 0]);
      const entity = viewer.entities.add({
        id: 'area-current',
        polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights(positions), width: 3, material: Cesium.Color.CYAN },
      });
      entitiesRef.current.push(entity);
    } else if (incidentArea.type === 'Polygon') {
      const closed = [...coords.flatMap(c => [c[0], c[1], 0]), coords[0][0], coords[0][1], 0];
      const entity = viewer.entities.add({
        id: 'area-current',
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArrayHeights(closed)),
          material: Cesium.Color.CYAN.withAlpha(0.2),
          outline: true,
          outlineColor: Cesium.Color.CYAN,
          outlineWidth: 2,
        },
      });
      entitiesRef.current.push(entity);
    }
  }, [viewer, incidentArea, clearEntities]);

  const minVertices = getMinVertices(mode);
  const hintText = drawing
    ? `${vertices.length}/${minVertices} points placed${vertices.length < minVertices ? `, need ${minVertices - vertices.length} more` : ''}`
    : '';

  return (
    <div className="area-tool" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', padding: '8px', background: 'var(--bg-level-1)', borderRadius: '8px', border: '1px solid var(--outline-primary)' }}>
      <div style={{ display: 'flex', gap: '4px' }}>
        {(['Point', 'LineString', 'Polygon'] as AreaType[]).map((m) => (
          <button
            key={m}
            type="button"
            className={`btn ${mode === m ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => { setMode(m); setVertices([]); clearEntities(); }}
            disabled={drawing}
            style={{ fontSize: '12px', padding: '4px 8px' }}
          >
            {m}
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-primary" onClick={startDrawing} disabled={drawing} style={{ fontSize: '12px' }}>
        {drawing ? 'Drawing…' : 'Start Drawing'}
      </button>
      {drawing && (
        <>
          <span style={{ fontSize: '12px', color: 'var(--text-2)', marginLeft: '8px' }}>{hintText}</span>
          <button
            type="button"
            id="area-finish"
            data-testid="area-finish"
            className="btn btn-primary"
            onClick={finishDrawing}
            disabled={!canFinish}
            style={{ fontSize: '12px' }}
          >
            Finish
          </button>
          <button
            type="button"
            id="area-cancel"
            data-testid="area-cancel"
            className="btn btn-secondary"
            onClick={cancelDrawing}
            style={{ fontSize: '12px' }}
          >
            Cancel
          </button>
        </>
      )}
      <button type="button" className="btn btn-danger" onClick={clearArea} disabled={drawing} style={{ fontSize: '12px' }}>
        Clear Area
      </button>
      {error && <div className="area-tool-error" style={{ color: 'var(--error-50)', fontSize: '12px', marginTop: '4px', width: '100%' }}>{error}</div>}
    </div>
  );
}