/**
 * The dashboard: keeps the selected channel, its simulated subscribers and the
 * service's limits, and connects the views to each other.
 */
export class DashboardApp {
  #api;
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
  constructor(api, meter, subscriberFactory, views, win, maxSubscribers) {
    this.#api = api;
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
    v.publisher.addEventListener("published", (e) => v.map.published(e.detail.id));
    v.publisher.addEventListener("schemasaved", () => this.#renderChannels());
    v.subscribers.addEventListener("add", (e) => this.#addSubscribers(e.detail.count));
    v.subscribers.addEventListener("remove", (e) => this.#removeSubscriber(e.detail.slot));
    v.subscribers.addEventListener("stopall", () => this.#stopAll());
    this.#meter.addEventListener("change", () => this.#queueRender());
    this.#window.addEventListener("pagehide", () => this.#stopAll());
    this.#window.addEventListener("hashchange", () => this.#selectFromHash());
    // No network polling: limits reload only when a channel is created. This timer
    // only redraws the local pace figure as the last minute rolls on.
    this.#window.setInterval(() => this.#queueRender(), 5_000);

    v.subscribers.render([], false);
    await Promise.all([this.#loadLimits(), this.#loadChannels()]);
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

  async #loadChannels() {
    try {
      this.#channels = await this.#api.channels();
      this.#renderChannels();
    } catch (err) {
      this.#views.channels.showError(`Couldn't list channels: ${err.message}`);
    }
  }

  #selectFromHash() {
    const id = decodeURIComponent(this.#window.location.hash.slice(1));
    const channel = this.#channels.find((c) => c.channel_id === id);
    if (channel && channel.channel_id !== this.#channel?.channel_id) this.#select(channel);
  }

  #select(channel) {
    if (channel.channel_id === this.#channel?.channel_id) return;
    this.#stopAll();
    this.#channel = channel;
    this.#window.history.replaceState(null, "", `#${channel.channel_id}`);
    this.#views.map.reset(`ch-${channel.channel_id}`);
    this.#views.publisher.setChannel(channel);
    this.#views.log.clear();
    this.#renderChannels();
    this.#renderSubscribers();
  }

  async #created(channelId) {
    await Promise.all([this.#loadChannels(), this.#loadLimits()]);
    const channel = this.#channels.find((c) => c.channel_id === channelId);
    if (channel) this.#select(channel);
  }

  #addSubscribers(count) {
    if (!this.#channel || !this.#info) return;
    for (let n = 0; n < count; n++) {
      const used = new Set(this.#subscribers.map((s) => s.slot));
      const slot = [...Array(this.#maxSubscribers).keys()].find((i) => !used.has(i));
      if (slot === undefined) break;
      const sub = this.#subscriberFactory.create(slot, this.#channel.channel_id, this.#info.limits.subrequests_per_stream);
      sub.addEventListener("change", () => this.#queueRender());
      sub.addEventListener("delivery", (e) => {
        this.#views.map.delivered(e.detail.event.id, sub);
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
