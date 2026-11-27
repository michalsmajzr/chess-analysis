import type { EngineEvaluation } from "../types/Engine";
import { v4 as uuidv4 } from "uuid";
import type {
  EvaluationRequest,
  EvaluationResponse,
  EvaluationUnsubscribe,
} from "../types/WebSocket";
import { ReconnectingSocket } from "./ReconnectingSocket";

type Entry = {
  request: EvaluationRequest;
  evaluation?: EngineEvaluation;
  listeners: Set<() => void>;
};

function isEvaluation(value: unknown): value is EvaluationResponse {
  if (!value || typeof value !== "object") {
    return false;
  }
  const message = value as Partial<EvaluationResponse>;
  return (
    message.type === "evaluation" &&
    typeof message.gameId === "string" &&
    typeof message.fen === "string" &&
    typeof message.requestId === "string" &&
    typeof message.score === "number" &&
    Number.isFinite(message.score) &&
    (message.mate === undefined ||
      (typeof message.mate === "number" && Number.isFinite(message.mate))) &&
    (message.depth === undefined ||
      (typeof message.depth === "number" && Number.isFinite(message.depth)))
  );
}

/** One connection for all boards. Inactive entries retain their last score. */
export class StockfishEvalbarClient {
  private entries = new Map<string, Entry>();
  private connection = new ReconnectingSocket({
    getUrl: () => this.getUrl(),
    shouldConnect: () => this.hasSubscribers(),
    retryDelay: 3000,
    onOpen: socket => this.handleOpen(socket),
    onMessage: event => this.handleMessage(event),
    onClose: () => {},
  });

  getEvaluation(gameId: string) {
    return this.entries.get(gameId)?.evaluation;
  }

  subscribe(gameId: string, fen: string, listener: () => void) {
    let entry = this.entries.get(gameId);
    const changed = !entry || entry.request.fen !== fen;
    const inactive = !entry?.listeners.size;

    if (!entry) {
      entry = { request: this.request(gameId, fen), listeners: new Set() };
      this.entries.set(gameId, entry);
    } else if (changed) {
      // Keep the last evaluation until a response for this request arrives.
      entry.request = this.request(gameId, fen);
    }

    entry.listeners.add(listener);

    if (changed || inactive) {
      this.send(entry.request);
    }

    this.connect();

    return () => {
      entry.listeners.delete(listener);
      if (!entry.listeners.size) {
        this.send({ type: "unsubscribe", gameId });
      }

      // Bound retained scores without dropping mounted boards.
      for (const [id, candidate] of this.entries) {
        if (this.entries.size <= 1000) {
          break;
        }
        if (!candidate.listeners.size) {
          this.entries.delete(id);
        }
      }
      
      this.connection.closeIfIdle();
    };
  }

  private request(gameId: string, fen: string): EvaluationRequest {
    return { type: "analyze", gameId, fen, requestId: uuidv4() };
  }

  private hasSubscribers() {
    return [...this.entries.values()].some((entry) => entry.listeners.size > 0);
  }

  private send(request: EvaluationRequest | EvaluationUnsubscribe) {
    this.connection.send(JSON.stringify(request));
  }

  private connect() {
    this.connection.connect();
  }

  private handleOpen(socket: WebSocket) {
    for (const entry of this.entries.values()) {
      if (entry.listeners.size) {
        socket.send(JSON.stringify(entry.request));
      }
    }
  }

  private handleMessage(event: MessageEvent) {
    try {
      const message: unknown = JSON.parse(event.data);
      if (!isEvaluation(message)) return;

      const entry = this.entries.get(message.gameId);

      if (
        !entry ||
        message.requestId !== entry.request.requestId ||
        message.fen !== entry.request.fen
      ) return;

      entry.evaluation = {
        score: message.score,
        mate: message.mate,
        depth: message.depth,
      };

      entry.listeners.forEach(listener => listener());
    } catch {
      /* Ignore malformed messages and retain the last evaluation. */
    }
  }

  private getUrl() {
    return process.env.NEXT_PUBLIC_EVAL_WS_URL ||
      `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/eval`;
  }
}

export const stockfishEvalbarClient = new StockfishEvalbarClient();
