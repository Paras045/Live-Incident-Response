import { useEffect, useRef, useState } from 'react';
import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import type { DeviceInfo } from '@cockpit/protocol';
import { config, type MapTerrain, type MapTiles } from '../config';
import { useTelemetryStore, type TelemetryState } from '../store/telemetry.store';
import { useIncidentStore } from '../store/incident.store';
import { computeParticipantFreshness, computeDroneFreshness, computeFreshness, type FreshnessState, FRESHNESS_THRESHOLDS } from '@cockpit/protocol';
import type { IncidentMarker, IncidentPhoto } from '@cockpit/protocol';
import { TESTIDS, FEATURE4_TESTIDS } from '../testids';

// Export viewer ref for AreaTool
export let viewerRef: { current: Cesium.Viewer | null } = { current: null };

const HOME_FLY_HEIGHT_M = 1500;
const PAN_MIN_HEIGHT_M = 400;

/* Cockpit palette (libs/shared/configs/colors.ts) */
const COLOR_TRACK = Cesium.Color.fromCssColorString('#6D8AD3');

/* Cockpit map assets (apps/cockpit/public/assets), copied into public/assets. */
const DOCK_ICON = {
  onlineSelected: 'assets/docks/online-selected-dock.svg',
  onlineUnselected: 'assets/docks/online-unselected-dock.svg',
  offlineSelected: 'assets/docks/offline-selected-dock.svg',
  offlineUnselected: 'assets/docks/offline-unselected-dock.svg',
};
const DRONE_MODEL = { selected: 'assets/models/drone-model.glb', unselected: 'assets/models/unSelected-drone.glb' };
/* DEFAULT_DRONE_MODEL_STYLE in libs/shared/map devices-entities-sytles.ts */
const DRONE_MODEL_STYLE = { minimumPixelSize: 86, maximumScale: 300, scale: 1.0 };
const DOCK_SCALE_BY_DISTANCE = new Cesium.NearFarScalar(500, 0.9, 8000, 0.4);
const STALE_AFTER_MS = 5000;
/* Height reference: dotted drop line to the ground plus a height label beside the device. */
const HEIGHT_LINE_MATERIAL = new Cesium.PolylineDashMaterialProperty({
  color: Cesium.Color.WHITE.withAlpha(0.8),
  gapColor: Cesium.Color.TRANSPARENT,
  dashLength: 10,
});
const MIN_HEIGHT_LINE_M = 0.5;
/* Camera pitch for the 2D (top-down) and 3D (oblique) views. */
const PITCH_2D = -Cesium.Math.PI_OVER_TWO;
const PITCH_3D = Cesium.Math.toRadians(-45);
export type MapView = '2d' | '3d';

function dockIcon(online: boolean, selected: boolean): string {
  if (online) return selected ? DOCK_ICON.onlineSelected : DOCK_ICON.onlineUnselected;
  return selected ? DOCK_ICON.offlineSelected : DOCK_ICON.offlineUnselected;
}

function droneOrientation(lon: number, lat: number, alt: number, headingDeg: number): Cesium.Quaternion {
  const position = Cesium.Cartesian3.fromDegrees(lon, lat, alt);
  const hpr = new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(headingDeg), 0, 0);
  return Cesium.Transforms.headingPitchRollQuaternion(position, hpr);
}

function createImageryProvider(kind: MapTiles): Cesium.UrlTemplateImageryProvider {
  if (kind === 'osm') {
    return new Cesium.UrlTemplateImageryProvider({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      credit: '© OpenStreetMap contributors',
    });
  }
  return new Cesium.UrlTemplateImageryProvider({
    url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    credit: 'Google',
  });
}

async function applyTerrain(viewer: Cesium.Viewer, kind: MapTerrain): Promise<void> {
  if (kind !== 'world') return;
  try {
    if (config.ionToken) Cesium.Ion.defaultAccessToken = config.ionToken;
    const terrain = await Cesium.createWorldTerrainAsync();
    if (viewer.isDestroyed()) return;
    viewer.scene.terrainProvider = terrain;
    viewer.scene.globe.depthTestAgainstTerrain = true;
    viewer.scene.requestRender();
  } catch (e) {
    // Keep the flat ellipsoid so the map still works offline or without Cesium ion access.
    console.warn('[map] Cesium World Terrain unavailable, using flat terrain', e);
  }
}

/** Ground height (m, ellipsoid) under a point, from the loaded globe tiles; remembers the last value per key. */
function groundHeight(viewer: Cesium.Viewer, cache: Map<string, number>, key: string, lon: number, lat: number): number {
  const h = viewer.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(lon, lat));
  if (h !== undefined && Number.isFinite(h)) cache.set(key, h);
  return cache.get(key) ?? 0;
}

/** Viewer options mirrored from the monorepo's cesium-map-service defaults. */
function viewerOptions(): Cesium.Viewer.ConstructorOptions {
  return {
    animation: false,
    timeline: false,
    homeButton: false,
    infoBox: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    shouldAnimate: false,
    sceneMode: Cesium.SceneMode.SCENE3D,
    selectionIndicator: false,
    useBrowserRecommendedResolution: true,
    baseLayerPicker: false,
    requestRenderMode: true,
    maximumRenderTimeChange: Infinity,
    scene3DOnly: true,
    showRenderLoopErrors: false,
    targetFrameRate: 30,
    geocoder: false,
    orderIndependentTranslucency: false,
    msaaSamples: 1,
    skyAtmosphere: false,
    skyBox: false,
    shadows: false,
    contextOptions: {
      allowTextureFilterAnisotropic: false,
      webgl: { powerPreference: 'high-performance', alpha: false, failIfMajorPerformanceCaveat: false },
    },
    baseLayer: new Cesium.ImageryLayer(createImageryProvider(config.mapTiles)),
  };
}

function tuneScene(viewer: Cesium.Viewer): void {
  const { scene } = viewer;
  scene.terrainProvider = new Cesium.EllipsoidTerrainProvider();
  scene.globe.tileCacheSize = 1000;
  scene.globe.maximumScreenSpaceError = 2;
  scene.highDynamicRange = false;
  scene.fog.enabled = false;
  scene.globe.enableLighting = false;
  scene.globe.showGroundAtmosphere = false;
  if (scene.sun) scene.sun.show = false;
  if (scene.moon) scene.moon.show = false;
  const ctrl = scene.screenSpaceCameraController;
  ctrl.minimumZoomDistance = 20;
  ctrl.maximumZoomDistance = 50000;
  ctrl.enableLook = false;
}

const trackId = (id: string) => `track:${id}`;
const heightLineId = (id: string) => `hline:${id}`;
const heightLabelId = (id: string) => `hlabel:${id}`;
const DERIVED_PREFIXES = ['track:', 'hline:', 'hlabel:'];

/** Device id an entity belongs to (strips track/height-line/height-label prefixes). */
function ownerId(entityId: string): string {
  const prefix = DERIVED_PREFIXES.find((p) => entityId.startsWith(p));
  return prefix ? entityId.slice(prefix.length) : entityId;
}

function formatHeight(m: number): string {
  return `${Math.round(m)} m`;
}

/** Dotted line from `top` straight down to `groundH`, plus a height label beside `top`. Hidden when on the ground. */
function syncHeightReference(
  viewer: Cesium.Viewer,
  deviceId: string,
  lon: number,
  lat: number,
  topH: number,
  groundH: number,
  labelText: string,
): void {
  const line = viewer.entities.getOrCreateEntity(heightLineId(deviceId));
  if (!line.polyline) {
    line.polyline = new Cesium.PolylineGraphics({ width: 1.5, material: HEIGHT_LINE_MATERIAL, arcType: Cesium.ArcType.NONE });
  }
  line.polyline.positions = new Cesium.ConstantProperty(Cesium.Cartesian3.fromDegreesArrayHeights([lon, lat, topH, lon, lat, groundH]));
  line.show = topH - groundH > MIN_HEIGHT_LINE_M;

  const label = viewer.entities.getOrCreateEntity(heightLabelId(deviceId));
  if (!label.label) {
    label.label = new Cesium.LabelGraphics({
      font: '12px Inter, sans-serif',
      fillColor: Cesium.Color.WHITE,
      showBackground: true,
      backgroundColor: Cesium.Color.fromCssColorString('#1e1e20').withAlpha(0.8),
      backgroundPadding: new Cesium.Cartesian2(6, 3),
      horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      pixelOffset: new Cesium.Cartesian2(30, 0),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    });
  }
  label.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat, topH));
  label.label.text = new Cesium.ConstantProperty(labelText);
}

function panToDevice(viewer: Cesium.Viewer, state: TelemetryState, lastSeq: { current: number }, ground: Map<string, number>): void {
  const req = state.panRequest;
  if (!req || req.seq === lastSeq.current) return;
  lastSeq.current = req.seq;
  const dd = state.data[req.deviceId];
  const pos = dd?.global_position?.position;
  const dock = dd?.dock?.dock_location;
  const target = pos
    ? { lon: pos.longitude, lat: pos.latitude }
    : dock
      ? { lon: dock.longitude, lat: dock.latitude }
      : null;
  if (!target) return;
  const groundH = groundHeight(viewer, ground, `pan:${req.deviceId}`, target.lon, target.lat);
  const height = Math.max(viewer.camera.positionCartographic.height, groundH + PAN_MIN_HEIGHT_M);
  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(target.lon, target.lat, height),
    orientation: { heading: 0, pitch: -Cesium.Math.PI_OVER_TWO, roll: 0 },
    duration: 0.8,
  });
}

function syncEntities(
  viewer: Cesium.Viewer,
  state: TelemetryState,
  flownHome: { current: boolean },
  ground: Map<string, number>,
): void {
  const byId = new Map<string, DeviceInfo>(state.devices.map((d) => [d.id, d]));
  const incidentStore = useIncidentStore.getState();
  const participants = incidentStore.participants;
  const incidentArea = incidentStore.incidentArea;

  // --- Existing drone/dock sync ---
  for (const device of state.devices) {
    const dd = state.data[device.id];

    if (device.type === 'dock') {
      const loc = dd?.dock?.dock_location;
      if (!loc) continue;
      const entity = viewer.entities.getOrCreateEntity(device.id);
      const dockGround = groundHeight(viewer, ground, device.id, loc.longitude, loc.latitude);
      entity.position = new Cesium.ConstantPositionProperty(
        Cesium.Cartesian3.fromDegrees(loc.longitude, loc.latitude, dockGround),
      );
      syncHeightReference(viewer, device.id, loc.longitude, loc.latitude, dockGround, dockGround, `${formatHeight(loc.altitude)} ASL`);
      const online = Date.now() - (dd?.heartbeat?.device_heartbeat_timestamp ?? 0) < STALE_AFTER_MS;
      const dockSelected = byId.get(device.droneId ?? '')?.id === state.selectedDeviceId;
      if (!entity.billboard) {
        entity.billboard = new Cesium.BillboardGraphics({
          width: 44, height: 44, verticalOrigin: Cesium.VerticalOrigin.CENTER,
          scaleByDistance: DOCK_SCALE_BY_DISTANCE, disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
        entity.label = new Cesium.LabelGraphics({
          text: device.name, font: '13px Inter, sans-serif', fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK, outlineWidth: 2, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.TOP, pixelOffset: new Cesium.Cartesian2(0, 24),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
      }
      entity.billboard!.image = new Cesium.ConstantProperty(dockIcon(online, dockSelected));
      if (!flownHome.current) {
        flownHome.current = true;
        viewer.camera.flyTo({
          destination: Cesium.Cartesian3.fromDegrees(loc.longitude, loc.latitude, dockGround + HOME_FLY_HEIGHT_M),
          duration: 1.5,
        });
      }
      continue;
    }

    const pos = dd?.global_position?.position;
    if (!pos) continue;
    const selected = state.selectedDeviceId === device.id;
    const status = dd?.flight_status?.flight_status ?? '';
    const heading = dd?.attitude?.yaw ?? 0;
    const home = dd?.global_position?.home_position;
    const homeGround = home ? groundHeight(viewer, ground, `home:${device.id}`, home.longitude, home.latitude) : 0;
    const offset = homeGround - (pos.elevation - pos.height);
    const droneH = pos.elevation + offset;
    const groundBelow = groundHeight(viewer, ground, `below:${device.id}`, pos.longitude, pos.latitude);
    const entity = viewer.entities.getOrCreateEntity(device.id);
    entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(pos.longitude, pos.latitude, droneH));
    entity.orientation = new Cesium.ConstantProperty(droneOrientation(pos.longitude, pos.latitude, droneH, heading));
    syncHeightReference(viewer, device.id, pos.longitude, pos.latitude, droneH, groundBelow, formatHeight(pos.height));
    if (!entity.model) {
      entity.model = new Cesium.ModelGraphics({
        scale: DRONE_MODEL_STYLE.scale, minimumPixelSize: DRONE_MODEL_STYLE.minimumPixelSize,
        maximumScale: DRONE_MODEL_STYLE.maximumScale, heightReference: Cesium.HeightReference.NONE,
      });
      entity.label = new Cesium.LabelGraphics({
        font: '13px Inter, sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2, style: Cesium.LabelStyle.FILL_AND_OUTLINE, verticalOrigin: Cesium.VerticalOrigin.TOP,
        pixelOffset: new Cesium.Cartesian2(0, 28), disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }
    entity.model!.uri = new Cesium.ConstantProperty(selected ? DRONE_MODEL.selected : DRONE_MODEL.unselected);
    entity.label!.text = new Cesium.ConstantProperty(`${device.name} ${status}`.trim());

    const track = state.track[device.id];
    if (track && track.length >= 2) {
      const line = viewer.entities.getOrCreateEntity(trackId(device.id));
      const positions = Cesium.Cartesian3.fromDegreesArrayHeights(track.flatMap(([lon, lat, asl]) => [lon, lat, asl + offset]));
      if (!line.polyline) line.polyline = new Cesium.PolylineGraphics({ width: 2, material: COLOR_TRACK });
      line.polyline.positions = new Cesium.ConstantProperty(positions);
    }
  }

  // Clean up old drone/dock entities
  for (const entity of viewer.entities.values.slice()) {
    if (!byId.has(ownerId(String(entity.id)))) viewer.entities.remove(entity);
  }

  // --- Incident Markers (FR-4.1) ---
  const { markers, photos } = incidentStore;
  const currentNow = Date.now();

  for (const marker of markers) {
    const [lon, lat] = marker.coordinates;
    const entity = viewer.entities.getOrCreateEntity(`incident:marker:${marker.id}`);
    entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat, 5));
    if (!entity.billboard) {
      entity.billboard = new Cesium.BillboardGraphics({
        image: 'assets/markers/marker.svg',
        width: 32,
        height: 32,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      entity.label = new Cesium.LabelGraphics({
        font: '12px Inter, sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.TOP,
        pixelOffset: new Cesium.Cartesian2(0, -30),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        showBackground: true,
        backgroundColor: Cesium.Color.BLACK.withAlpha(0.8),
        backgroundPadding: new Cesium.Cartesian2(6, 3),
      });
    }
    entity.label!.text = new Cesium.ConstantProperty(marker.label);
    entity.billboard!.color = new Cesium.ConstantProperty(Cesium.Color.RED);

    // Author/time badge
    const author = incidentStore.participants.find(p => p.participantId === marker.authorId);
    const authorBadge = viewer.entities.getOrCreateEntity(`incident:marker:${marker.id}:author`);
    authorBadge.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat, 10));
    authorBadge.label = new Cesium.LabelGraphics({
      text: `${author?.name ?? 'Unknown'} • ${new Date(marker.createdAt).toLocaleTimeString()}`,
      font: '10px Inter, sans-serif',
      fillColor: Cesium.Color.WHITE,
      outlineColor: Cesium.Color.BLACK,
      outlineWidth: 2,
      style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      pixelOffset: new Cesium.Cartesian2(0, -40),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      showBackground: true,
      backgroundColor: Cesium.Color.BLACK.withAlpha(0.7),
      backgroundPadding: new Cesium.Cartesian2(4, 2),
    });
  }

  // Clean up removed markers
  const activeMarkerIds = new Set(markers.map(m => m.id));
  for (const entity of viewer.entities.values.slice()) {
    const id = String(entity.id);
    if (id.startsWith('incident:marker:') && !id.includes(':author')) {
      const markerId = id.replace('incident:marker:', '');
      if (!activeMarkerIds.has(markerId)) {
        viewer.entities.remove(entity);
        // Also remove author badge
        const authorBadge = viewer.entities.getById(`incident:marker:${markerId}:author`);
        if (authorBadge) viewer.entities.remove(authorBadge);
      }
    }
  }

  // --- Incident Photos (FR-4.3) ---
  for (const photo of photos) {
    if (photo.latitude === undefined || photo.longitude === undefined) continue;
    const entity = viewer.entities.getOrCreateEntity(`incident:photo:${photo.id}`);
    entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(photo.longitude, photo.latitude, 5));
    if (!entity.billboard) {
      entity.billboard = new Cesium.BillboardGraphics({
        image: photo.dataUrl,
        width: 24,
        height: 24,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      entity.label = new Cesium.LabelGraphics({
        text: '📷',
        font: '16px Inter, sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.TOP,
        pixelOffset: new Cesium.Cartesian2(0, -20),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    } else {
      entity.billboard!.image = new Cesium.ConstantProperty(photo.dataUrl);
    }
    entity.billboard!.color = new Cesium.ConstantProperty(Cesium.Color.WHITE);
  }

  // Clean up removed photos
  const activePhotoIds = new Set(photos.filter(p => p.latitude !== undefined && p.longitude !== undefined).map(p => p.id));
  for (const entity of viewer.entities.values.slice()) {
    const id = String(entity.id);
    if (id.startsWith('incident:photo:')) {
      const photoId = id.replace('incident:photo:', '');
      if (!activePhotoIds.has(photoId)) {
        viewer.entities.remove(entity);
      }
    }
  }

  // --- Participant entities (FR-2.2) ---
  const now = currentNow;
  for (const p of participants) {
    if (p.latitude === undefined || p.longitude === undefined) continue;
    const entity = viewer.entities.getOrCreateEntity(`participant:${p.participantId}`);
    const freshness = computeParticipantFreshness(p.locationTimestamp, now);
    const isOwner = p.role === 'owner';
    const color = isOwner ? Cesium.Color.ORANGE : Cesium.Color.CYAN;
    const freshnessColor = freshness === 'Live' ? Cesium.Color.LIME :
      freshness === 'Delayed' ? Cesium.Color.YELLOW :
      freshness === 'Stale' ? Cesium.Color.ORANGE :
      freshness === 'Disconnected' ? Cesium.Color.RED : Cesium.Color.GRAY;

    entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(p.longitude, p.latitude, 10));
    if (!entity.billboard) {
      entity.billboard = new Cesium.BillboardGraphics({
        image: 'assets/markers/person.svg', width: 28, height: 28,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      entity.label = new Cesium.LabelGraphics({
        font: '12px Inter, sans-serif', fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK, outlineWidth: 2, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.TOP, pixelOffset: new Cesium.Cartesian2(0, -30),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }
    entity.label!.text = new Cesium.ConstantProperty(p.name);
    entity.billboard!.color = new Cesium.ConstantProperty(isOwner ? Cesium.Color.ORANGE : Cesium.Color.CYAN);

    // Accuracy circle
    const accuracy = p.locationAccuracy ?? 10;
    const circle = viewer.entities.getOrCreateEntity(`participant:${p.participantId}:accuracy`);
    circle.ellipse = new Cesium.EllipseGraphics({
      semiMinorAxis: accuracy, semiMajorAxis: accuracy,
      material: color.withAlpha(0.15), outline: true, outlineColor: color.withAlpha(0.5), outlineWidth: 1,
      height: 5, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
    });
    circle.show = accuracy > 1;

    // Freshness badge
    const badge = viewer.entities.getOrCreateEntity(`participant:${p.participantId}:freshness`);
    badge.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(p.longitude, p.latitude, 15));
    badge.label = new Cesium.LabelGraphics({
      text: freshness, font: '10px Inter, sans-serif', fillColor: freshnessColor,
      outlineColor: Cesium.Color.BLACK, outlineWidth: 2, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM, pixelOffset: new Cesium.Cartesian2(0, -40),
      disableDepthTestDistance: Number.POSITIVE_INFINITY, showBackground: true,
      backgroundColor: Cesium.Color.BLACK.withAlpha(0.7), backgroundPadding: new Cesium.Cartesian2(4, 2),
    });
  }

  // --- Incident Area entity (FR-2.4) ---
  if (incidentArea) {
    const areaEntity = viewer.entities.getOrCreateEntity('incident:area');
    if (incidentArea.type === 'Point' && incidentArea.coordinates.length === 1) {
      const [lon, lat] = incidentArea.coordinates[0];
      areaEntity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat, 20));
      if (!areaEntity.billboard) {
        areaEntity.billboard = new Cesium.BillboardGraphics({
          image: 'assets/markers/incident-point.svg', width: 36, height: 36,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM, disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
        areaEntity.label = new Cesium.LabelGraphics({
          text: incidentArea.label ?? 'Incident Area', font: '14px Inter, sans-serif',
          fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE, verticalOrigin: Cesium.VerticalOrigin.TOP,
          pixelOffset: new Cesium.Cartesian2(0, -24), disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
      }
      areaEntity.polygon = undefined; areaEntity.polyline = undefined;
    } else if (incidentArea.type === 'LineString') {
      const positions = incidentArea.coordinates.flatMap(c => [c[0], c[1], 0]);
      areaEntity.polyline = new Cesium.PolylineGraphics({
        positions: Cesium.Cartesian3.fromDegreesArrayHeights(positions), width: 3, material: Cesium.Color.CYAN,
        clampToGround: true,
      });
      areaEntity.billboard = undefined; areaEntity.polygon = undefined;
    } else if (incidentArea.type === 'Polygon') {
      const closed = [...incidentArea.coordinates.flatMap(c => [c[0], c[1], 0]), incidentArea.coordinates[0][0], incidentArea.coordinates[0][1], 0];
      areaEntity.polygon = new Cesium.PolygonGraphics({
        hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArrayHeights(closed)),
        material: Cesium.Color.CYAN.withAlpha(0.2), outline: true, outlineColor: Cesium.Color.CYAN, outlineWidth: 2,
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
      });
      areaEntity.billboard = undefined; areaEntity.polyline = undefined;
    }
  } else {
    // Remove area entity if no area
    const areaEntity = viewer.entities.getById('incident:area');
    if (areaEntity) viewer.entities.remove(areaEntity);
  }

  viewer.scene.requestRender();
}

/** Orbit the camera around the point at the centre of the screen to a top-down (2D) or oblique (3D) pitch. */
function setView(viewer: Cesium.Viewer, view: MapView): void {
  const { scene, camera } = viewer;
  const canvas = scene.canvas;
  const centre = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
  const target =
    scene.globe.pick(camera.getPickRay(centre)!, scene) ?? camera.pickEllipsoid(centre, scene.globe.ellipsoid);
  scene.screenSpaceCameraController.enableTilt = view === '3d';
  if (!target) return;
  const range = Math.max(Cesium.Cartesian3.distance(camera.positionWC, target), 200);
  camera.flyToBoundingSphere(new Cesium.BoundingSphere(target, 0), {
    offset: new Cesium.HeadingPitchRange(camera.heading, view === '2d' ? PITCH_2D : PITCH_3D, range),
    duration: 0.8,
  });
}

/** Build serializable snapshot for test hook window.__incidentState */
function buildIncidentStateSnapshot(
  telemetryState: TelemetryState,
  incidentState: ReturnType<typeof useIncidentStore.getState>,
  now: number
) {
  const { devices, data, timestamps, selectedDeviceId, getDroneFreshness } = telemetryState;
  const { participants, incidentArea, markers, photos, messages } = incidentState;

  // Known telemetry keys (from protocol)
  const KNOWN_TELEMETRY_KEYS = [
    'heartbeat',
    'global_position',
    'attitude',
    'battery',
    'flight_status',
    'video',
    'alerts',
    'dock',
  ];

  const drones = devices
    .filter((d) => d.type === 'drone')
    .map((d) => {
      const droneId = d.id;
      const droneData = data[droneId];
      const ts = timestamps[droneId] ?? {};
      const battery = droneData?.battery as { percent?: number } | undefined;
      const flightStatus = droneData?.flight_status as { flight_status?: string } | undefined;
      const position = droneData?.global_position as {
        position?: { latitude: number; longitude: number; height: number; elevation: number };
        timestamp?: number;
      } | undefined;

      // Telemetry freshness (from latest telemetry attribute)
      const telemetryFreshness = getDroneFreshness(droneId);

      // Video freshness - prefer live video state tracked by DronePanel, else fallback
      const videoPayload = droneData?.video as { enabled?: boolean; url?: string | null } | undefined;
      const storedVideoFreshness = telemetryState.videoFreshness[droneId];
      let videoFreshness: FreshnessState = 'Unavailable';
      if (videoPayload?.enabled && videoPayload?.url) {
        videoFreshness = storedVideoFreshness ?? (telemetryFreshness === 'Live' ? 'Live' : telemetryFreshness);
      }

      // Age in seconds (from global_position timestamp or latest telemetry)
      const latestTs = position?.timestamp ?? ts.global_position ?? ts.heartbeat ?? ts.battery ?? ts.flight_status;
      const ageSeconds = latestTs ? (now - latestTs) / 1000 : null;

      // Unknown fields shown in panel
      const unknownFields = droneData ? Object.keys(droneData).filter((k) => !KNOWN_TELEMETRY_KEYS.includes(k)) : [];

      return {
        id: droneId,
        label: d.name,
        position: position?.position
          ? { lat: position.position.latitude, lon: position.position.longitude, height: position.position.height }
          : { lat: 0, lon: 0, height: 0 },
        freshness: telemetryFreshness,
        ageSeconds: ageSeconds ?? null,
        // Panel displayed values:
        batteryPercent: battery?.percent ?? null,
        flightStatus: flightStatus?.flight_status ?? null,
        videoFreshness,
        unknownTelemetryFields: unknownFields,
      };
    });

  const participantsSnapshot = participants
    .filter((p) => p.latitude !== undefined && p.longitude !== undefined)
    .map((p) => {
      const freshness = computeParticipantFreshness(p.locationTimestamp, now);
      const ageSeconds = p.locationTimestamp ? (now - p.locationTimestamp) / 1000 : null;
      return {
        id: p.participantId,
        label: p.name,
        position: { lat: p.latitude!, lon: p.longitude! },
        freshness,
        ageSeconds: ageSeconds ?? null,
      };
    });

  let areaSnapshot = null;
  if (incidentArea) {
    const ageSeconds = incidentArea.updatedAt ? (now - incidentArea.updatedAt) / 1000 : null;
    // Area freshness based on updatedAt
    const freshness = incidentArea.updatedAt ? computeFreshness(incidentArea.updatedAt, now) : 'Unavailable';
    areaSnapshot = {
      type: incidentArea.type,
      coordinates: incidentArea.coordinates,
      label: incidentArea.label,
      freshness,
      ageSeconds: ageSeconds ?? null,
    };
  }

  // Markers snapshot (FR-4.1)
  const markersSnapshot = markers.map((m) => {
    const author = participants.find(p => p.participantId === m.authorId);
    return {
      id: m.id,
      label: m.label,
      position: { lon: m.coordinates[0], lat: m.coordinates[1] },
      authorId: m.authorId,
      authorName: author?.name ?? 'Unknown',
      createdAt: m.createdAt,
      freshness: computeFreshness(m.createdAt, now),
    };
  });

  // Photos snapshot (FR-4.3)
  const photosSnapshot = photos.map((p) => ({
    id: p.id,
    dataUrl: p.dataUrl,
    position: p.latitude !== undefined && p.longitude !== undefined ? { lat: p.latitude, lon: p.longitude } : undefined,
    authorId: p.authorId,
    createdAt: p.createdAt,
    freshness: computeFreshness(p.createdAt, now),
  }));

  // Messages snapshot (FR-4.2)
  const messagesSnapshot = messages.map((m) => {
    const author = participants.find(p => p.participantId === m.authorId);
    return {
      id: m.id,
      text: m.text,
      recipient: m.recipient,
      authorId: m.authorId,
      authorName: author?.name ?? 'Unknown',
      createdAt: m.createdAt,
      freshness: computeFreshness(m.createdAt, now),
    };
  });

  return {
    timestamp: now,
    selectedDroneId: selectedDeviceId,
    drones,
    participants: participantsSnapshot,
    area: areaSnapshot,
    markers: markersSnapshot,
    photos: photosSnapshot,
    messages: messagesSnapshot,
  };
}

export function CesiumMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<MapView>('3d');
  const [viewer, setViewer] = useState<Cesium.Viewer | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let viewerInstance: Cesium.Viewer | null = null;
    let handler: Cesium.ScreenSpaceEventHandler | null = null;
    let unsubscribeTelemetry: (() => void) | null = null;
    let unsubscribeIncident: (() => void) | null = null;
    let destroyed = false;

    try {
      viewerInstance = new Cesium.Viewer(container, viewerOptions());
      if (destroyed) {
        viewerInstance.destroy();
        return;
      }
      viewerRef.current = viewerInstance;
      setViewer(viewerInstance);
      setError(null);
      tuneScene(viewerInstance);
      void applyTerrain(viewerInstance, config.mapTerrain);
      const ground = new Map<string, number>();
      const flownHome = { current: false };
      const lastPanSeq = { current: 0 };

      // Handle WebGL context loss via canvas event
      const canvas = viewerInstance.scene.canvas;
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        console.warn('[CesiumMap] WebGL context lost');
        setError(new Error('WebGL context lost'));
      });
      canvas.addEventListener('webglcontextrestored', () => {
        console.log('[CesiumMap] WebGL context restored - reload to recover');
      });

      handler = new Cesium.ScreenSpaceEventHandler(viewerInstance.scene.canvas);
      handler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
        const picked = viewerInstance?.scene.pick(movement.position);
        const entityId = picked?.id instanceof Cesium.Entity ? String(picked.id.id) : null;
        if (!entityId) return;
        const deviceId = ownerId(entityId);
        if (entityId.startsWith('track:')) return;
        const { devices, select } = useTelemetryStore.getState();
        if (devices.some((d) => d.id === deviceId && d.type === 'drone')) select(deviceId);
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

      const doSync = () => {
        if (viewerInstance && !viewerInstance.isDestroyed()) {
          syncEntities(viewerInstance, useTelemetryStore.getState(), flownHome, ground);
          panToDevice(viewerInstance, useTelemetryStore.getState(), lastPanSeq, ground);

          // Expose test hook: window.__incidentState
          const telemetryState = useTelemetryStore.getState();
          const incidentState = useIncidentStore.getState();
          const now = incidentState.socketConnected ? Date.now() : telemetryState.serverNow;
          const snapshot = buildIncidentStateSnapshot(telemetryState, incidentState, now);
          window.__incidentState = snapshot;
        }
      };
      doSync();

      unsubscribeTelemetry = useTelemetryStore.subscribe(() => doSync());
      unsubscribeIncident = useIncidentStore.subscribe(() => doSync());

    } catch (err) {
      console.error('[CesiumMap] Failed to initialize viewer:', err);
      setError(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    return () => {
      destroyed = true;
      unsubscribeTelemetry?.();
      unsubscribeIncident?.();
      handler?.destroy();
      if (viewerInstance) {
        viewerRef.current = null;
        viewerInstance.destroy();
      }
      setViewer(null);
    };
  }, []);

  const choose = (next: MapView) => {
    const v = viewerRef.current;
    if (!v || next === view) return;
    setViewState(next);
    setView(v, next);
  };

  if (error) {
    return (
      <div className="map-container map-error" data-testid={TESTIDS.mapCanvas}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-2)', padding: '24px', textAlign: 'center' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🗺️</div>
          <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '8px' }}>Map unavailable</div>
          <div style={{ fontSize: '12px', color: 'var(--text-3)', maxWidth: '300px' }}>
            WebGL context could not be initialized. The map requires hardware acceleration.
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
            style={{ marginTop: '16px' }}
          >
            Retry
          </button>
        </div>
        <div className="map-view-toggle" role="group" aria-label="Map view" data-testid={TESTIDS.mapViewToggle}>
          {(['2d', '3d'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className={v === view ? 'active' : undefined}
              aria-pressed={v === view}
              data-testid={v === '2d' ? TESTIDS.mapView2d : TESTIDS.mapView3d}
              onClick={() => choose(v)}
              disabled
            >
              {v.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <div ref={containerRef} className="map-container" data-testid={TESTIDS.mapCanvas} />
      <div className="map-view-toggle" role="group" aria-label="Map view" data-testid={TESTIDS.mapViewToggle}>
        {(['2d', '3d'] as const).map((v) => (
          <button
            key={v}
            type="button"
            className={v === view ? 'active' : undefined}
            aria-pressed={v === view}
            data-testid={v === '2d' ? TESTIDS.mapView2d : TESTIDS.mapView3d}
            onClick={() => choose(v)}
          >
            {v.toUpperCase()}
          </button>
        ))}
      </div>
    </>
  );
}
