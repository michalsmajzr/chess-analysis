import type { BoardDragData, ObsBoardData, ObsGameData, ObsServerMessage } from "@/types/Obs";
import { ReconnectingSocket } from "./ReconnectingSocket";

type Listener<T> = (data: T) => void;

export class BroadcastClient {
  private connection = new ReconnectingSocket({
    getUrl: () => `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/obs`,
    shouldConnect: () => this.needsSocket(),
    retryDelay: 100,
    onOpen: socket => this.handleOpen(socket),
    onMessage: (event, socket) => this.handleMessage(event, socket),
    onClose: event => this.handleClose(event),
  });
  private pending = new Map<string, string>(); // Messages that are waiting to be sent until the publisher is authorized.
  private published = new Map<string, string>(); // Messages that have been sent and should be resent if the connection is lost and reestablished.

  private boardListeners = new Set<Listener<ObsBoardData>>();
  private dragListeners = new Set<Listener<BoardDragData>>();
  private gameCountListeners = new Set<Listener<number>>();
  private gameListeners = new Map<number, Set<Listener<ObsGameData | null>>>();

  private publisherListeners = new Set<Listener<{ active: boolean; message?: string }>>(); // Listeners that are notified when the publisher status changes.
  private publisherToken: string | null = null; // The token used to authenticate as a publisher.
  private authTimeout: ReturnType<typeof setTimeout> | undefined; // A timer to detect if the server does not respond to the publisher authentication request.
  private publisherRequested = false; // User has requested to be a publisher, but the server has not yet confirmed it.
  private publisherAuthorized = false; // User has been authorized as a publisher by the server.

  // Notifies all publisher listeners of the current status.
  private notifyPublisher(active: boolean, message?: string) {
    this.publisherListeners.forEach(listener => listener({ active, message }));
  }

  private needsSocket() {
    return this.publisherRequested || this.boardListeners.size > 0 || this.dragListeners.size > 0 ||
      this.gameCountListeners.size > 0 || [...this.gameListeners.values()].some(listeners => listeners.size > 0);
  }

  private connect() {
    if (typeof window !== "undefined") this.connection.connect();
  }

  private handleOpen(socket: WebSocket) {
      // If the user has requested to be a publisher and has a token, send the authentication request.
      if (this.publisherRequested && this.publisherToken) {
        socket.send(JSON.stringify({ type: "publisher-auth", token: this.publisherToken }));
      }

      // Resubscribe to all active subscriptions.
      if (this.boardListeners.size) {
        socket.send(JSON.stringify({ type: "subscribe-board" }));
      }

      // Resubscribe to all active subscriptions.
      if (this.gameCountListeners.size) {
        socket.send(JSON.stringify({ type: "subscribe-game-count" }));
      }

      // Resubscribe to all active subscriptions.
      for (const [game, listeners] of this.gameListeners) {
        if (listeners.size) {
          socket.send(JSON.stringify({ type: "subscribe-game", game }));
        }
      }
  }

  private handleMessage(event: MessageEvent, socket: WebSocket) {
      try {
        // Parse the message and handle it based on its type.
        const message = JSON.parse(event.data) as ObsServerMessage;
        if (message.type === "publisher-authenticated") {
          clearTimeout(this.authTimeout);
          this.publisherAuthorized = true;
          this.notifyPublisher(true, "Token is valid. Broadcasting is active.");
          for (const pending of this.pending.values()) {
            socket.send(pending);
          }
          this.pending.clear();
          for (const published of this.published.values()) {
            socket.send(published);
          }
        }

        // If the server rejects the publisher authentication, clear the pending messages and notify the listeners.
        if (message.type === "publisher-auth-failed") {
          clearTimeout(this.authTimeout);
          this.publisherAuthorized = false;
          this.publisherRequested = false;
          this.pending.clear();
          this.notifyPublisher(false, message.message);
        }

        // If the server revokes the publisher status, clear the pending messages and notify the listeners.
        if (message.type === "publisher-revoked") {
          this.publisherAuthorized = false;
          this.publisherRequested = false;
          this.notifyPublisher(false, "Broadcasting has been taken over by another client.");
        }

        // Notify the appropriate listeners based on the message type.
        if (message.type === "board") {
          this.boardListeners.forEach(listener => listener(message.data));
        }
        if (message.type === "board-drag") {
          this.dragListeners.forEach(listener => listener(message.data));
        }
        if (message.type === "game-count") {
          this.gameCountListeners.forEach(listener => listener(message.count));
        }
        if (message.type === "game") {
          this.gameListeners.get(message.game)?.forEach(listener => listener(message.data));
        }
        if (message.type === "game-removed") {
          this.gameListeners.get(message.game)?.forEach(listener => listener(null));
        }
      } catch {}
  }

  private handleClose(event: CloseEvent) {
      this.publisherAuthorized = false;
      if (event?.code === 1008 && this.publisherRequested) {
        this.publisherRequested = false;
        clearTimeout(this.authTimeout);
        this.pending.clear();
        this.notifyPublisher(false, "Server rejected the permission to broadcast. Please verify the token.");
      }
  }

  // Sends a message to the server. If the message requires publisher authorization and the user is not authorized, it will be queued until the user is authorized.
  private send(message: unknown, key: string, retain = false) {
    const serialized = JSON.stringify(message);
    const type = typeof message === "object" && message !== null && "type" in message
      ? (message as { type?: unknown }).type
      : undefined;
    const requiresPublisher = typeof type === "string" &&
      (type.startsWith("publish-") || type === "switch-camera");
    if (retain) {
      this.published.set(key, serialized);
    }
    // A standby client does not even open the broadcast connection merely
    // because its local board changed. It can still connect as a viewer.
    if (requiresPublisher && !this.publisherRequested) {
      return;
    }

    this.connect(); // Ensure the socket is connected before sending the message.
    const sent = (!requiresPublisher || this.publisherAuthorized) && this.connection.send(serialized);
    if (!sent && !retain && !(typeof type === "string" && type.startsWith("subscribe-"))) {
      this.pending.set(key, serialized); // Queue the message until the user is authorized.
    }
  }

  // Activates the publisher mode with the given token. If the token is valid, the user will be able to broadcast messages to the server.
  activatePublisher(token: string) {
    const normalized = token.trim().toUpperCase();
    if (!normalized) {
      this.notifyPublisher(false, "Enter a broadcast token.");
      return;
    }

    this.publisherToken = normalized;
    this.publisherRequested = true;
    this.publisherAuthorized = false;
    this.notifyPublisher(false, "Verifying token…");
    clearTimeout(this.authTimeout);
    this.authTimeout = setTimeout(() => {
      if (!this.publisherAuthorized) {
        this.publisherRequested = false;
        this.pending.clear();
        this.notifyPublisher(false, "Server verification failed. Please check your connection and try again.");
      }
    }, 10000);

    // Attempt to connect and send the publisher authentication request.
    this.connect();
    this.connection.send(JSON.stringify({ type: "publisher-auth", token: this.publisherToken }));
  }

  // Subscribes to publisher status changes. The listener will be called immediately with the current status and whenever the status changes.
  subscribePublisherStatus(listener: Listener<{ active: boolean; message?: string }>) {
    this.publisherListeners.add(listener);
    listener({ active: this.publisherAuthorized });
    return () => {
      this.publisherListeners.delete(listener);
    };
  }
  
  publishGame(game: number, data: ObsGameData) {
    this.send({ type: "publish-game", game, data }, `publish-game:${game}`, true);
  }

  publishGameCount(count: number) {
    for (const key of [...this.published.keys()]) {
      const match = /^publish-game:(\d+)$/.exec(key);
      if (match && Number(match[1]) > count) {
        this.published.delete(key);
      }
    }
    this.send({ type: "publish-game-count", count }, "publish-game-count", true);
  }

  publishBoard(data: ObsBoardData) {
    this.send({ type: "publish-board", data }, "publish-board", true);
  }

  publishBoardDrag(data: BoardDragData) {
    this.send({ type: "publish-board-drag", data }, "publish-board-drag", true);
  }
  
  switchCamera(board: number) {
    this.send({ type: "switch-camera", board }, "switch-camera");
  }

  subscribeGameCount(listener: Listener<number>) {
    this.gameCountListeners.add(listener);
    this.send({ type: "subscribe-game-count" }, "subscribe-game-count");
    return () => {
      this.gameCountListeners.delete(listener);
    };
  }

  subscribeGame(game: number, listener: Listener<ObsGameData | null>) {
    const listeners = this.gameListeners.get(game) ?? new Set();
    listeners.add(listener);
    this.gameListeners.set(game, listeners);
    this.send({ type: "subscribe-game", game }, `subscribe-game:${game}`);
    return () => {
      listeners.delete(listener);
    };
  }

  subscribeBoard(listener: Listener<ObsBoardData>, dragListener?: Listener<BoardDragData>) {
    this.boardListeners.add(listener);
    if (dragListener) {
      this.dragListeners.add(dragListener);
    }
    this.send({ type: "subscribe-board" }, "subscribe-board");
    return () => {
      this.boardListeners.delete(listener);
      if (dragListener) {
        this.dragListeners.delete(dragListener);
      }
    };
  }
}

export const broadcastClient = new BroadcastClient();
