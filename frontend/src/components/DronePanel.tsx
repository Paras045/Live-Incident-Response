import React, { useEffect, useRef, useState } from 'react';
import { useTelemetryStore } from '../store/telemetry.store';
import { VideoTile } from './VideoTile';
import { DRONE_TESTIDS } from '../testids';
import { LOW_BATTERY_THRESHOLD } from '@cockpit/protocol';
import type { FreshnessState, BatteryPayload, FlightStatusPayload, GlobalPositionPayload, AttitudePayload } from '@cockpit/protocol';
import { useBugFlags } from '../hooks/useBugFlags';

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

function fmt(v: number | undefined, unit: string, digits = 1): string {
  return v === undefined || Number.isNaN(v) ? '—' : `${v.toFixed(digits)} ${unit}`;
}

function batteryColor(percent: number | undefined): string {
  if (percent === undefined) return 'var(--text-2)';
  if (percent <= LOW_BATTERY_THRESHOLD) return 'var(--danger)';
  if (percent <= 40) return 'var(--warning)';
  return 'var(--success)';
}

function freshnessColor(state: FreshnessState): string {
  switch (state) {
    case 'Live': return 'var(--success)';
    case 'Delayed': return 'var(--warning)';
    case 'Stale': return 'var(--warning)';
    case 'Disconnected': return 'var(--danger)';
    case 'Unavailable': return 'var(--text-3)';
  }
}

function freshnessIcon(state: FreshnessState): string {
  switch (state) {
    case 'Live': return '●';
    case 'Delayed': return '◐';
    case 'Stale': return '○';
    case 'Disconnected': return '✕';
    case 'Unavailable': return '—';
  }
}

export function DronePanel() {
  const { devices, selectedDeviceId, data, getFreshness, getDroneFreshness, select, setVideoFreshness: setStoreVideoFreshness } = useTelemetryStore();
  const { isBugActive } = useBugFlags();
  const drones = devices.filter((d) => d.type === 'drone');
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const [videoFreshness, setVideoFreshness] = useState<FreshnessState>('Unavailable');
  const [videoStalled, setVideoStalled] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId);
  const firstDroneId = drones[0]?.id;
  const currentDroneId = isBugActive('BUG_WRONG_DRONE_TELEMETRY') && firstDroneId
    ? firstDroneId
    : (selectedDevice?.type === 'drone' ? selectedDevice.id : selectedDevice?.droneId);
  const video = currentDroneId ? data[currentDroneId]?.video : undefined;
  const videoEnabled = video?.enabled === true && !!video?.url;

  // Video freshness detection: check if frames are advancing and element has data
  useEffect(() => {
    lastVideoTimeRef.current = -1;
    setVideoStalled(false);
    setVideoReady(false);
    if (!videoEnabled) return;

    const check = () => {
      const videoEl = videoRef.current;
      if (!videoEl) {
        setVideoReady(false);
        return;
      }
      const ready = videoEl.readyState >= 2 && videoEl.dataset.state === 'playing';
      setVideoReady(ready);
      const currentTime = videoEl.currentTime;
      if (lastVideoTimeRef.current >= 0 && Math.abs(currentTime - lastVideoTimeRef.current) < 0.05) {
        setVideoStalled(true);
      } else if (currentTime > 0) {
        setVideoStalled(false);
      }
      lastVideoTimeRef.current = currentTime;
    };

    check();
    const interval = setInterval(check, 1000);
    return () => clearInterval(interval);
  }, [videoEnabled, currentDroneId]);

  useEffect(() => {
    let next: FreshnessState;
    if (!videoEnabled) {
      next = 'Unavailable';
    } else if (isBugActive('BUG_FROZEN_VIDEO_LIVE')) {
      // BUG: ignore frozen frames, keep video as Live
      next = 'Live';
    } else if (videoStalled || !videoReady) {
      next = 'Disconnected';
    } else {
      const telemetryFreshness = currentDroneId ? getDroneFreshness(currentDroneId) : 'Unavailable';
      next = telemetryFreshness === 'Live' ? 'Live' : telemetryFreshness;
    }
    setVideoFreshness(next);
    if (currentDroneId) setStoreVideoFreshness(currentDroneId, next);
  }, [videoEnabled, videoStalled, videoReady, currentDroneId, data, getDroneFreshness, setStoreVideoFreshness, isBugActive]);

  // If no drone selected but drones exist, select first
  useEffect(() => {
    if (!selectedDeviceId && drones.length > 0) {
      select(drones[0].id);
    }
  }, [drones, selectedDeviceId, select]);

  if (drones.length === 0) {
    return (
      <section className="panel" data-testid={DRONE_TESTIDS.panel}>
        <h2 className="panel-title">Drones</h2>
        <p className="muted" style={{ padding: '12px', textAlign: 'center' }}>No drones connected</p>
      </section>
    );
  }

  const selected = devices.find((d) => d.id === selectedDeviceId);
  const droneId = selected?.type === 'drone' ? selected.id : selected?.droneId;
  const displayDroneId = isBugActive('BUG_WRONG_DRONE_TELEMETRY') && firstDroneId ? firstDroneId : droneId;
  const droneData = displayDroneId ? data[displayDroneId] : undefined;
  const telemetryFreshness = displayDroneId ? getDroneFreshness(displayDroneId) : 'Unavailable';

  const battery = droneData?.battery as BatteryPayload | undefined;
  const flightStatus = droneData?.flight_status as FlightStatusPayload | undefined;
  const position = droneData?.global_position as GlobalPositionPayload | undefined;
  const attitude = droneData?.attitude as AttitudePayload | undefined;

  // Collect unknown telemetry fields for display and test hook
  const unknownFields = droneId
    ? Object.keys(droneData ?? {}).filter((k) => !KNOWN_TELEMETRY_KEYS.includes(k))
    : [];

  return (
    <section className="panel" data-testid={DRONE_TESTIDS.panel}>
      <h2 className="panel-title">
        <span data-testid={DRONE_TESTIDS.name}>Drones</span>
        {/* Drone selector dropdown */}
        <select
          data-testid={DRONE_TESTIDS.selector}
          value={selectedDeviceId ?? ''}
          onChange={(e) => select(e.target.value)}
          style={{ fontSize: '12px', padding: '4px 8px', marginLeft: 'auto', minWidth: '160px' }}
          aria-label="Select drone"
        >
          {drones.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </h2>

      {/* Overall telemetry freshness badge */}
      <div className="freshness-row" style={{ marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span className="muted" style={{ fontSize: '12px' }}>Telemetry:</span>
        <span
          data-testid={DRONE_TESTIDS.freshnessBadge}
          className="freshness-badge"
          style={{
            background: freshnessColor(telemetryFreshness),
            color: 'white',
            padding: '2px 8px',
            borderRadius: '12px',
            fontSize: '11px',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.5px',
          }}
        >
          {freshnessIcon(telemetryFreshness)} {telemetryFreshness}
        </span>
        {droneId && (
          <span className="muted" style={{ fontSize: '11px' }}>
            Age: {fmt((useTelemetryStore.getState().serverNow - (useTelemetryStore.getState().timestamps[droneId]?.global_position ?? 0)) / 1000, 's', 0)}
          </span>
        )}
      </div>

      {selected && (
        <dl className="telemetry" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 12px', fontSize: '13px' }}>
          {/* Name/State row */}
          <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <dt style={{ fontWeight: 600 }}>{selected.name}</dt>
            <dd data-testid={DRONE_TESTIDS.state} style={{ margin: 0 }}>
              <span
                className={`pill pill-${flightStatus?.flight_status?.toLowerCase() ?? 'unknown'}`}
                data-testid={DRONE_TESTIDS.flightStatus}
              >
                {flightStatus?.flight_status ?? 'unknown'}
              </span>
            </dd>
          </div>

          {/* Battery with low-battery warning */}
          <dt>Battery</dt>
          <dd data-testid={DRONE_TESTIDS.battery} style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
            <span style={{ color: batteryColor(battery?.percent), fontWeight: 600 }}>
              {fmt(battery?.percent, '%', 0)}
            </span>
            {battery?.voltage !== undefined && (
              <span className="muted" style={{ fontSize: '12px' }}>({fmt(battery.voltage, 'V')})</span>
            )}
            {battery?.percent !== undefined && battery.percent <= LOW_BATTERY_THRESHOLD && (
              <span
                data-testid={DRONE_TESTIDS.batteryWarning}
                className="pill pill-error"
                style={{ fontSize: '10px', padding: '1px 6px' }}
              >
                ⚠ LOW BATTERY
              </span>
            )}
            {battery?.remaining_flight_time !== undefined && (
              <span className="muted" style={{ fontSize: '12px', marginLeft: 'auto' }}>
                ~{fmt(battery.remaining_flight_time / 60, 'min', 0)}
              </span>
            )}
          </dd>

          {/* Position */}
          <dt>Position</dt>
          <dd data-testid={DRONE_TESTIDS.position} style={{ margin: 0 }}>
            {position?.position ? (
              <>
                {fmt(position.position.latitude, '°', 5)}, {fmt(position.position.longitude, '°', 5)}
                <span className="muted" style={{ marginLeft: '8px', fontSize: '12px' }}>
                  {fmt(position.position.gps_satellites, 'sat', 0)}
                </span>
              </>
            ) : (
              <span className="muted">—</span>
            )}
          </dd>

          {/* Altitude */}
          <dt>Altitude</dt>
          <dd data-testid={DRONE_TESTIDS.altitude} style={{ margin: 0 }}>
            {position?.position ? (
              <>
                RLT: {fmt(position.position.height, 'm')} ·
                ASL: {fmt(position.position.elevation, 'm')}
              </>
            ) : (
              <span className="muted">—</span>
            )}
          </dd>

          {/* Heading */}
          <dt>Heading</dt>
          <dd data-testid={DRONE_TESTIDS.heading} style={{ margin: 0 }}>
            {fmt(attitude?.yaw, '°', 0)}
          </dd>

          {/* Speed */}
          {position?.speed && (
            <>
              <dt>H-Speed</dt>
              <dd data-testid={DRONE_TESTIDS.telemetryRow('hspeed')} style={{ margin: 0 }}>{fmt(position.speed.horizontal, 'm/s')}</dd>
              <dt>V-Speed</dt>
              <dd data-testid={DRONE_TESTIDS.telemetryRow('vspeed')} style={{ margin: 0 }}>{fmt(position.speed.vertical, 'm/s')}</dd>
            </>
          )}

          {/* Home distance */}
          {position?.home_position && (
            <>
              <dt>Home Dist.</dt>
              <dd data-testid={DRONE_TESTIDS.telemetryRow('home-dist')} style={{ margin: 0 }}>{fmt(position.home_position.distance, 'm', 0)}</dd>
            </>
          )}

          {/* Dynamic/unknown telemetry fields */}
          {unknownFields.length > 0 && (
            <>
              <dt style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--border)', paddingTop: '8px', marginTop: '8px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-3)' }}>
                Additional Telemetry
              </dt>
              {unknownFields.map((key) => (
                <Fragment key={key}>
                  <dt>{key}</dt>
                  <dd data-testid={DRONE_TESTIDS.telemetryRow(key)} style={{ margin: 0 }}>
                    {JSON.stringify(droneData?.[key as keyof typeof droneData], null, 2)}
                  </dd>
                </Fragment>
              ))}
            </>
          )}
        </dl>
      )}

      {/* Video section with separate freshness badge */}
      <div style={{ marginTop: '16px', borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
        <div className="freshness-row" style={{ marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: '12px' }}>Video:</span>
          <span
            data-testid={DRONE_TESTIDS.videoFreshness}
            className="freshness-badge"
            style={{
              background: freshnessColor(videoFreshness),
              color: 'white',
              padding: '2px 8px',
              borderRadius: '12px',
              fontSize: '11px',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
            }}
          >
            {freshnessIcon(videoFreshness)} {videoFreshness}
          </span>
        </div>
        <VideoTile
          ref={videoRef}
          testId={DRONE_TESTIDS.video}
        />
      </div>

      {/* Test hook data - exposed via window.__incidentState is handled in CesiumMap */}
    </section>
  );
}

const Fragment = React.Fragment;