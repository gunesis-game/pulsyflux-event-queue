import { ApiClient } from "./api-client.js";
import { BusMapView } from "./bus-map-view.js";
import { ChannelStore } from "./channel-store.js";
import { ChannelsView } from "./channels-view.js";
import { DashboardApp } from "./dashboard-app.js";
import { Dom } from "./dom.js";
import { EventLogView } from "./event-log-view.js";
import { JsonHighlighter } from "./json-highlighter.js";
import { LimitsView } from "./limits-view.js";
import { PublisherView } from "./publisher-view.js";
import { RequestMeter } from "./request-meter.js";
import { SampleGenerator } from "./sample-generator.js";
import { SchemaFieldFactory } from "./schema-field-factory.js";
import { SchemaHasher } from "./schema-hasher.js";
import { SchemaImporter } from "./schema-importer.js";
import { SchemaMakerView } from "./schema-maker-view.js";
import { SchemaTemplates } from "./schema-templates.js";
import { SubscriberFactory } from "./subscriber-factory.js";
import { SubscribersView } from "./subscribers-view.js";
import { Toaster } from "./toaster.js";

/** Composition root of the dashboard: builds every object and injects its collaborators. */
export class DashboardContainer {
  #window;

  /** @param {Window} win */
  constructor(win) {
    this.#window = win;
  }

  app() {
    const w = this.#window;
    const doc = w.document;
    const dom = new Dom(doc);
    const fetchFn = (...args) => w.fetch(...args);
    const api = new ApiClient(w.location.origin, fetchFn);
    const store = new ChannelStore(w.localStorage, "messagebus.schemas", 32); // existing key: keeps what browsers saved
    const meter = new RequestMeter(w.localStorage, () => Date.now(), "messagebus.hub-requests.");
    const hasher = new SchemaHasher(32, w.crypto.subtle);
    const generator = new SampleGenerator(Math.random, () => w.crypto.randomUUID());
    const highlighter = new JsonHighlighter(dom);
    const toaster = new Toaster(dom.byId("toasts"), dom);
    const factory = new SchemaFieldFactory();
    const reducedMotion = w.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const maxSubscribers = 8; // one per categorical colour

    const views = {
      limits: new LimitsView(dom.byId("limits"), dom),
      channels: new ChannelsView(dom.byId("channels"), dom, store),
      publisher: new PublisherView(dom.byId("publisher"), dom, api, store, generator, hasher, meter, toaster),
      subscribers: new SubscribersView(dom.byId("subscribers"), dom, maxSubscribers),
      log: new EventLogView(dom.byId("log"), dom, highlighter),
      map: new BusMapView(dom.byId("map"), dom, reducedMotion),
      maker: new SchemaMakerView(dom.byId("maker"), dom, factory, new SchemaImporter(factory), new SchemaTemplates(),
        hasher, generator, highlighter, api, store, toaster),
    };
    return new DashboardApp(api, store, meter, new SubscriberFactory(api, fetchFn, meter, 3_000), views, w, maxSubscribers);
  }
}
