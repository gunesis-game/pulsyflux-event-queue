/**
 * The dashboard: keeps the selected channel, its simulated subscribers and the
 * service's limits, and connects the views to each other. The channel list is
 * this browser's own (ChannelStore): the service keeps no list of channels.
 */
export class DashboardApp {
  #api;
  #store;
  #meter;
  #subscriberFactory;
  #views;
  #window;
  #maxSubscribers;

  #info = null; // last GET /limits answer
  #channels = [];
  #channel = null;
  #subscribers = [];
  #renderQueued = false;

  /**
   * @param {{ limits, channels, publisher, subscribers, log, map, maker }} views
   */
  constructor(api, store, meter, subscriberFactory, views, win, maxSubscribers) {
    this.#api = api;
    this.#store = store;
    this.#meter = meter;
    this.#subscriberFactory = subscriberFactory;
    this.#views = views;
    this.#window = win;
    this.#maxSubscribers = maxSubscribers;
  }

  async start() {
    const v = this.#views;
    v.channels.addEventListener("select", (e) => this.#select(e.detail.channel));
    v.channels.addEventListener("create", () => v.maker.open());
    v.maker.addEventListener("created", (e) => this.#created(e.detail.channelId));
    v.publisher.addEventListener("published", () => v.map.published());
    v.publisher.addEventListener("schemasaved", () => this.#loadChannels());
    v.subscribers.addEventListener("add", (e) => this.#addSubscribers(e.detail.count));
    v.subscribers.addEventListener("remove", (e) => this.#removeSubscriber(e.detail.slot));
    v.subscribers.addEventListener("stopall", () => this.#stopAll());
    this.#meter.addEventListener("change", () => this.#queueRender());
    this.#window.addEventListener("pagehide", () => this.#stopAll());
    this.#window.addEventListener("hashchange", () => this.#selectFromHash());
    // No network polling: limits load once. This timer
    // only redraws the local pace figure as the last minute rolls on.
    this.#window.setInterval(() => this.#queueRender(), 5_000);

    v.subscribers.render([], false);
    this.#loadChannels();
    await this.#loadLimits();
    this.#selectFromHash();
  }

  async #loadLimits() {
    try {
      this.#info = await this.#api.limits();
      this.#views.maker.setLimits(this.#info.limits);
      this.#views.publisher.setLimits(this.#info.limits);
      this.#renderLimits();
    } catch (err) {
      this.#views.limits.showError(err.message);
    }
  }

  #loadChannels() {
    this.#channels = this.#store.channels();
    this.#renderChannels();
  }

  #selectFromHash() {
    const id = decodeURIComponent(this.#window.location.hash.slice(1));
    if (id) {
      this.#store.add(id); // a channel opened by link joins this browser's list
      this.#loadChannels();
    }
    const channel = this.#channels.find((c) => c.channel_id === id);
    if (channel && channel.channel_id !== this.#channel?.channel_id) this.#select(channel);
  }

  #select(channel) {
    if (channel.channel_id === this.#channel?.channel_id) return;
    this.#stopAll();
    this.#channel = channel;
    this.#window.history.replaceState(null, "", `#${channel.channel_id}`);
    this.#views.map.reset(channel.channel_id);
    this.#views.publisher.setChannel(channel);
    this.#views.log.clear();
    this.#renderChannels();
    this.#renderSubscribers();
  }

  #created(channelId) {
    this.#loadChannels();
    const channel = this.#channels.find((c) => c.channel_id === channelId);
    if (channel) this.#select(channel);
  }

  #addSubscribers(count) {
    if (!this.#channel || !this.#info) return;
    for (let n = 0; n < count; n++) {
      const used = new Set(this.#subscribers.map((s) => s.slot));
      const slot = [...Array(this.#maxSubscribers).keys()].find((i) => !used.has(i));
      if (slot === undefined) break;
      const sub = this.#subscriberFactory.create(slot, this.#channel.channel_id);
      sub.addEventListener("change", () => this.#queueRender());
      sub.addEventListener("delivery", (e) => {
        this.#views.map.delivered(sub);
        this.#views.log.add(e.detail.event, sub);
      });
      this.#subscribers.push(sub);
      sub.start();
    }
    this.#views.map.setSubscribers(this.#subscribers);
    this.#renderSubscribers();
    this.#renderLimits();
  }

  #removeSubscriber(slot) {
    const sub = this.#subscribers.find((s) => s.slot === slot);
    sub?.stop();
    this.#subscribers = this.#subscribers.filter((s) => s !== sub);
    this.#views.map.setSubscribers(this.#subscribers);
    this.#renderSubscribers();
    this.#renderLimits();
  }

  #stopAll() {
    for (const sub of this.#subscribers) sub.stop();
    this.#subscribers = [];
    this.#views.map.setSubscribers([]);
    this.#renderSubscribers();
    this.#renderLimits();
  }

  /** Coalesces the frequent counter updates into one render every 100 ms. */
  #queueRender() {
    if (this.#renderQueued) return;
    this.#renderQueued = true;
    this.#window.setTimeout(() => {
      this.#renderQueued = false;
      this.#renderSubscribers();
      this.#renderLimits();
    }, 100);
  }

  #renderChannels() {
    this.#views.channels.render(this.#channels, this.#channel?.channel_id ?? null);
  }

  #renderSubscribers() {
    this.#views.subscribers.render(this.#subscribers, Boolean(this.#channel && this.#info));
  }

  #renderLimits() {
    if (!this.#info) return;
    this.#views.limits.render(this.#info, {
      today: this.#meter.today(),
      pace: this.#meter.pacePerDay(),
      subscribers: this.#subscribers.length,
    });
  }
}
