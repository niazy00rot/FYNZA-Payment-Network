import type { Response } from 'express';
import type { Logger } from '../shared/logger';

export interface LiveEvent {
  type: 'transfer' | 'alert' | 'alert.released' | 'balance' | 'hello';
  payload: unknown;
}

interface Subscriber {
  id: number;
  userId: string;
  res: Response;
}

/** Server-sent events hub: one channel per signed-in user. */
export class EventBus {
  private subscribers = new Map<number, Subscriber>();
  private nextId = 1;
  private heartbeat: NodeJS.Timeout;

  constructor(private readonly logger: Logger) {
    this.heartbeat = setInterval(() => this.ping(), 25_000);
    this.heartbeat.unref();
  }

  subscribe(userId: string, res: Response): () => void {
    const id = this.nextId++;
    this.subscribers.set(id, { id, userId, res });
    return () => {
      this.subscribers.delete(id);
    };
  }

  publish(userId: string, event: LiveEvent): void {
    for (const subscriber of this.subscribers.values()) {
      if (subscriber.userId !== userId) continue;
      try {
        subscriber.res.write(`data: ${JSON.stringify(event)}\n\n`);
      } catch (err) {
        this.logger.warn('sse write failed', { error: String(err) });
      }
    }
  }

  private ping(): void {
    for (const subscriber of this.subscribers.values()) {
      try {
        subscriber.res.write(': ping\n\n');
      } catch {
        /* ignore */
      }
    }
  }

  get size(): number {
    return this.subscribers.size;
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const subscriber of this.subscribers.values()) {
      try {
        subscriber.res.end();
      } catch {
        /* ignore */
      }
    }
    this.subscribers.clear();
  }
}
