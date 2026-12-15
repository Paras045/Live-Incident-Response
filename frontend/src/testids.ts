export const TESTIDS = {
  socketStatus: 'socket-status',
  mapCanvas: 'map-canvas',
  mapViewToggle: 'map-view-toggle',
  mapView2d: 'map-view-2d',
  mapView3d: 'map-view-3d',
  telemetryBattery: 'telemetry-battery',
  telemetryAltRlt: 'telemetry-alt-rlt',
  telemetryAltAgl: 'telemetry-alt-agl',
  telemetryAltAsl: 'telemetry-alt-asl',
  telemetryHSpeed: 'telemetry-hspeed',
  telemetryVSpeed: 'telemetry-vspeed',
  telemetryWind: 'telemetry-wind',
  telemetryHomeDistance: 'telemetry-home-distance',
  telemetryHeading: 'telemetry-heading',
  statusFlight: 'status-flight',
  videoPlayer: 'video-player',
  videoState: 'video-state',
  alertToast: 'alert-toast',
} as const;

export const deviceRowTestId = (id: string) => `device-row-${id}`;

export const DRONE_TESTIDS = {
  panel: 'drone-panel',
  selector: 'drone-selector',
  name: 'drone-name',
  state: 'drone-state',
  battery: 'drone-battery',
  batteryWarning: 'drone-battery-warning',
  position: 'drone-position',
  video: 'drone-video',
  videoFreshness: 'drone-video-freshness',
  freshnessBadge: 'drone-freshness-badge',
  telemetryRow: (attr: string) => `drone-telemetry-${attr}`,
  age: 'drone-age',
  heading: 'drone-heading',
  altitude: 'drone-altitude',
  flightStatus: 'drone-flight-status',
} as const;

// Feature 4: Markers + Photos + Chat
export const FEATURE4_TESTIDS = {
  // MarkerTool
  markerTool: 'marker-tool',
  markerLabelInput: 'marker-label-input',
  markerPlaceBtn: 'marker-place-btn',
  markerCancelBtn: 'marker-cancel-btn',
  markerPreview: 'marker-preview',
  markerListItem: (id: string) => `marker-list-item-${id}`,
  markerDelete: (id: string) => `marker-delete-${id}`,
  markerListEmpty: 'marker-list-empty',

  // ChatPanel
  chatPanel: 'chat-panel',
  chatTabAll: 'chat-tab-all',
  chatTab: (participantId: string) => `chat-tab-${participantId}`,
  chatMessage: (id: string) => `chat-message-${id}`,
  chatMessageAuthor: (id: string) => `chat-message-author-${id}`,
  chatMessageText: (id: string) => `chat-message-text-${id}`,
  chatMessageTime: (id: string) => `chat-message-time-${id}`,
  chatMessageStatus: (id: string) => `chat-message-status-${id}`,
  chatInput: 'chat-input',
  chatSendBtn: 'chat-send-btn',

  // PhotoTool
  photoTool: 'photo-tool',
  photoInput: 'photo-input',
  photoCaptureBtn: 'photo-capture-btn',
  photoPreview: 'photo-preview',
  photoRemoveBtn: 'photo-remove-btn',
  photoMapLocationCheckbox: 'photo-map-location-checkbox',
  photoCancelBtn: 'photo-cancel-btn',
  photoUploadBtn: 'photo-upload-btn',
} as const;
