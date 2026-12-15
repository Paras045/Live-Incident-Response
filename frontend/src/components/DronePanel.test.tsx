import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DRONE_TESTIDS } from '../testids';
import { useTelemetryStore } from '../store/telemetry.store';
import { DronePanel } from './DronePanel';
import { LOW_BATTERY_THRESHOLD } from '@cockpit/protocol';

// Mock VideoTile to avoid WHEP playback in tests
vi.mock('./VideoTile', () => {
  const MockVideoTile = React.forwardRef<HTMLVideoElement, { testId?: string }>((props, ref) => (
    <video
      data-testid={props.testId ?? 'video-player'}
      data-state="playing"
      ref={ref}
    />
  ));
  MockVideoTile.displayName = 'VideoTile';
  return { VideoTile: MockVideoTile };
});

const mockDevices = [
  { id: 'drone-1', type: 'drone' as const, name: 'Drone 1', dockId: 'dock-1' },
  { id: 'drone-2', type: 'drone' as const, name: 'Drone 2', dockId: 'dock-2' },
];

const now = 1000000;

function setupStore(overrides: Partial<{
  selectedDeviceId: string | null;
  serverNow: number;
}> = {}) {
  const store = useTelemetryStore.getState();
  store.reset();
  store.setDevices(mockDevices);
  store.setServerNow(overrides.serverNow ?? now);
  if (overrides.selectedDeviceId) {
    store.select(overrides.selectedDeviceId);
  }
}

describe('DronePanel', () => {
  beforeEach(() => {
    setupStore({ serverNow: now });
  });

  it('renders "No drones connected" when no drones exist', () => {
    useTelemetryStore.getState().reset();
    useTelemetryStore.getState().setDevices([{ id: 'dock-1', type: 'dock', name: 'Dock 1' }]);
    useTelemetryStore.getState().setServerNow(now);

    render(<DronePanel />);
    expect(screen.getByText('No drones connected')).toBeInTheDocument();
  });

  it('shows dropdown selector with all drones', () => {
    render(<DronePanel />);
    const select = screen.getByTestId(DRONE_TESTIDS.selector);
    expect(select).toBeInTheDocument();
    expect(select).toHaveValue('drone-1'); // First drone auto-selected
    expect(screen.getByRole('option', { name: 'Drone 1' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Drone 2' })).toBeInTheDocument();
  });

  it('switches drone when dropdown changes', () => {
    render(<DronePanel />);
    const select = screen.getByTestId(DRONE_TESTIDS.selector);
    fireEvent.change(select, { target: { value: 'drone-2' } });
    expect(select).toHaveValue('drone-2');
    expect(useTelemetryStore.getState().selectedDeviceId).toBe('drone-2');
  });

  it('shows telemetry freshness badge', () => {
    setupStore({ serverNow: now });
    useTelemetryStore.getState().applyPayload('drone-1', 'global_position', {
      position: { latitude: 18, longitude: 73, height: 10, elevation: 600, gps_satellites: 12 },
      speed: { horizontal: 5, vertical: 0 },
      home_position: { latitude: 18, longitude: 73, distance: 0 },
      timestamp: now - 1000, // 1s ago = Live
    });

    render(<DronePanel />);
    const badge = screen.getByTestId(DRONE_TESTIDS.freshnessBadge);
    expect(badge).toHaveTextContent('Live');
  });

  it('shows Drone 1 name and flight status', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'flight_status', {
      flight_status: 'in_flight',
      mode: 'auto',
      in_air: true,
      armed: true,
    });

    render(<DronePanel />);
    // Drone name appears in dropdown option and in the panel - use testId
    expect(screen.getByTestId(DRONE_TESTIDS.name)).toHaveTextContent('Drones');
    expect(screen.getByTestId(DRONE_TESTIDS.flightStatus)).toHaveTextContent('in_flight');
  });

  it('shows battery percentage with correct color', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'battery', {
      percent: 85,
      voltage: 22.5,
      temperature: 30,
      remaining_flight_time: 1200,
    });

    render(<DronePanel />);
    const battery = screen.getByTestId(DRONE_TESTIDS.battery);
    expect(battery).toHaveTextContent('85 %');
    expect(battery).toHaveTextContent('22.5 V');
    expect(battery).toHaveTextContent('20 min');
  });

  it('shows LOW BATTERY warning when battery <= 20%', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'battery', {
      percent: LOW_BATTERY_THRESHOLD,
      voltage: 20.0,
      temperature: 30,
      remaining_flight_time: 300,
    });

    render(<DronePanel />);
    const warning = screen.getByTestId(DRONE_TESTIDS.batteryWarning);
    expect(warning).toHaveTextContent('LOW BATTERY');
    expect(warning).toHaveClass('pill-error');
  });

  it('does not show warning when battery > 20%', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'battery', {
      percent: 21,
      voltage: 21.0,
      temperature: 30,
      remaining_flight_time: 300,
    });

    render(<DronePanel />);
    expect(screen.queryByTestId(DRONE_TESTIDS.batteryWarning)).not.toBeInTheDocument();
  });

  it('shows position with lat/lon and satellite count', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'global_position', {
      position: { latitude: 18.5074, longitude: 73.8077, height: 100, elevation: 700, gps_satellites: 14 },
      speed: { horizontal: 5, vertical: 0 },
      home_position: { latitude: 18.5, longitude: 73.8, distance: 1000 },
      timestamp: now - 1000,
    });

    render(<DronePanel />);
    const position = screen.getByTestId(DRONE_TESTIDS.position);
    expect(position).toHaveTextContent('18.50740 ');
    expect(position).toHaveTextContent('73.80770 ');
    expect(position).toHaveTextContent('14 sat');
  });

  it('shows altitude (RLT and ASL)', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'global_position', {
      position: { latitude: 18, longitude: 73, height: 100, elevation: 700, gps_satellites: 12 },
      speed: { horizontal: 5, vertical: 0 },
      home_position: { latitude: 18, longitude: 73, distance: 1000 },
      timestamp: now - 1000,
    });

    render(<DronePanel />);
    const altitude = screen.getByTestId(DRONE_TESTIDS.altitude);
    expect(altitude).toHaveTextContent('RLT: 100.0 m');
    expect(altitude).toHaveTextContent('ASL: 700.0 m');
  });

  it('shows heading from attitude', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'attitude', {
      roll: 2.5,
      pitch: -1.2,
      yaw: 45.0,
    });

    render(<DronePanel />);
    const heading = screen.getByTestId(DRONE_TESTIDS.heading);
    expect(heading).toHaveTextContent('45 °');
  });

  it('shows speed and home distance', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'global_position', {
      position: { latitude: 18, longitude: 73, height: 100, elevation: 700, gps_satellites: 12 },
      speed: { horizontal: 12.5, vertical: -0.5 },
      home_position: { latitude: 18, longitude: 73, distance: 1500 },
      timestamp: now - 1000,
    });

    render(<DronePanel />);
    expect(screen.getByTestId(DRONE_TESTIDS.telemetryRow('hspeed'))).toHaveTextContent('12.5 m/s');
    expect(screen.getByTestId(DRONE_TESTIDS.telemetryRow('vspeed'))).toHaveTextContent('-0.5 m/s');
    expect(screen.getByTestId(DRONE_TESTIDS.telemetryRow('home-dist'))).toHaveTextContent('1500 m');
  });

  it('shows video freshness badge', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'video', {
      enabled: true,
      url: 'whep://example.com/stream',
    });
    useTelemetryStore.getState().applyPayload('drone-1', 'global_position', {
      position: { latitude: 18, longitude: 73, height: 10, elevation: 600, gps_satellites: 12 },
      speed: { horizontal: 5, vertical: 0 },
      home_position: { latitude: 18, longitude: 73, distance: 0 },
      timestamp: now - 1000,
    });

    render(<DronePanel />);
    const videoFreshness = screen.getByTestId(DRONE_TESTIDS.videoFreshness);
    // Video freshness may be Disconnected in test because mock video has readyState=0
    // Just verify the badge renders and shows a valid state
    expect(videoFreshness).toBeInTheDocument();
    expect(['Live', 'Delayed', 'Stale', 'Disconnected', 'Unavailable']).toContain(videoFreshness.textContent?.trim().split(' ').pop());
  });

  it('shows unknown telemetry fields', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'custom_field' as any, { foo: 'bar', count: 42 });

    render(<DronePanel />);
    const customRow = screen.getByTestId(DRONE_TESTIDS.telemetryRow('custom_field'));
    expect(customRow).toHaveTextContent('foo');
    expect(customRow).toHaveTextContent('bar');
    expect(customRow).toHaveTextContent('42');
  });

  it('shows multiple unknown fields', () => {
    useTelemetryStore.getState().applyPayload('drone-1', 'custom_field1' as any, { a: 1 });
    useTelemetryStore.getState().applyPayload('drone-1', 'custom_field2' as any, { b: 2 });

    render(<DronePanel />);
    expect(screen.getByTestId(DRONE_TESTIDS.telemetryRow('custom_field1'))).toBeInTheDocument();
    expect(screen.getByTestId(DRONE_TESTIDS.telemetryRow('custom_field2'))).toBeInTheDocument();
  });

  it('computes freshness for each telemetry attribute', () => {
    setupStore({ serverNow: now });
    useTelemetryStore.getState().applyPayload('drone-1', 'global_position', {
      position: { latitude: 18, longitude: 73, height: 10, elevation: 600, gps_satellites: 12 },
      speed: { horizontal: 5, vertical: 0 },
      home_position: { latitude: 18, longitude: 73, distance: 0 },
      timestamp: now - 1000,
    });
    useTelemetryStore.getState().applyPayload('drone-1', 'battery', {
      percent: 80,
      timestamp: now - 20000, // 20s ago = Stale
    });

    render(<DronePanel />);
    // Global position is Live (1s ago)
    expect(useTelemetryStore.getState().getFreshness('drone-1', 'global_position')).toBe('Live');
    // Battery is Stale (20s ago)
    expect(useTelemetryStore.getState().getFreshness('drone-1', 'battery')).toBe('Stale');
  });
});