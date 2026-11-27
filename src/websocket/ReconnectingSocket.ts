type ReconnectingSocketOptions = {
  getUrl: () => string;
  shouldConnect: () => boolean;
  retryDelay: number;
  onOpen: (socket: WebSocket) => void;
  onMessage: (event: MessageEvent, socket: WebSocket) => void;
  onClose: (event: CloseEvent) => void;
};

/** Owns the connection and retry lifecycle; clients keep their protocol state. */
export class ReconnectingSocket {
  private socket: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: ReconnectingSocketOptions) {}

  get readyState() {
    return this.socket?.readyState;
  }

  send(message: string) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(message);
    return true;
  }

  connect() {
    if (this.socket || this.retry || !this.options.shouldConnect()) return;

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.options.getUrl());
    } catch {
      this.scheduleRetry();
      return;
    }

    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      if (!this.options.shouldConnect()) {
        this.socket = null;
        socket.close();
        return;
      }
      this.options.onOpen(socket);
    };
    socket.onmessage = event => {
      if (this.socket === socket) this.options.onMessage(event, socket);
    };
    socket.onerror = () => {
      if (socket.readyState === WebSocket.OPEN) socket.close();
    };
    socket.onclose = event => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.options.onClose(event);
      this.scheduleRetry();
    };
  }

  // Close the socket if there are no subscribers. If the socket is connecting, let it finish and then close it.
  closeIfIdle() {
    if (this.options.shouldConnect()) return;
    clearTimeout(this.retry);
    this.retry = undefined;
    if (this.socket?.readyState === WebSocket.OPEN) {
      const socket = this.socket;
      this.socket = null;
      socket.close();
    }
  }

  private scheduleRetry() {
    if (!this.options.shouldConnect() || this.retry) return;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      this.connect();
    }, this.options.retryDelay);
  }
}
