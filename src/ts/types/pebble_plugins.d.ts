// Ambient declarations for the phone-side plugin API (Pebble SDK 4.44+). Both
// methods are optional: an older phone app lacks them, so callers feature-detect.

interface PebbleNumericValue {
  value: number;
  unit?: string;
}

interface PebblePluginProperty {
  shortText?: { text?: string };
  numericValue?: PebbleNumericValue;
  [shape: string]: any;
}

interface PebblePluginInstance {
  instanceId?: string;
  properties?: Record<string, PebblePluginProperty>;
}

interface PebblePluginEnvelope {
  pluginUuid?: string;
  instances?: PebblePluginInstance[];
}

interface PebbleSourceSubscription {
  unsubscribe(): void;
}

interface PebbleSourceRequest {
  plugin?: string;
  category: string;
  item: string;
  properties?: string[];
  iconPixelSize?: { w: number; h: number };   // only needed when an icon property is read
  maxStalenessMs?: number;                    // 0 = do not serve a cached envelope: read the plugin fresh
  onData: (envelope: PebblePluginEnvelope) => void;
  onError?: (err: any) => void;
}

interface Pebble {
  enumeratePlugins?(): any[];
  subscribeToSource?(req: PebbleSourceRequest): PebbleSourceSubscription;
}

// ---- provider side: the API of a plugin script (Aika's own plugin.js, src/ts/plugin/) ----
// Evaluated by the phone app's plugin host, cold-started per request (20 s timeout), with
// fetch / XMLHttpRequest / localStorage available (localStorage is shared with the same app's PKJS).

interface PebbleSourceRequestIn {
  kind: 'source';
  category: string;
  item: string;
  properties?: string[];                  // a hint of what the subscriber reads
  iconPixelSize?: { w: number; h: number };
  trigger?: { category: string; item: string };
}

interface PebbleSourceResponder {
  // envelope: { validUntilMs?, instances: [{ instanceId, properties: { prop: { shape: payload } } }] }
  data(envelope: { validUntilMs?: number; instances: any[] }): void;
  error(code: string, message?: string): void;
}

interface Pebble {
  registerSourceHandler?(handler: (request: PebbleSourceRequestIn, respond: PebbleSourceResponder) => void): void;
}
