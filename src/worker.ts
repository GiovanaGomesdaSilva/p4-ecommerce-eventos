import 'reflect-metadata';
import 'dotenv/config';
import { createClient } from 'redis';
import { container } from './container/container';
import { NotificationService } from './services/NotificationService';
import { ORDER_QUEUE_KEY } from './queues/RedisOrderQueue';
import { Order } from './domain/Order';
import logger from './lib/logger';

async function main() {
  const redis = createClient({ url: process.env.REDIS_URL });
  await redis.connect();

  const notification = container.get(NotificationService);
  logger.info(`Worker aguardando pedidos na fila "${ORDER_QUEUE_KEY}"...`);

  while (true) {
    const result = await redis.brPop(ORDER_QUEUE_KEY, 0);
    if (!result) continue;

    const order: Order = JSON.parse(result.element);

    try {
      const preview = await notification.orderConfirmed(order);
      logger.info(`E-mail do pedido #${order.id} enviado: ${preview}`);
    } catch (error: any) {
      logger.error(`Falha ao enviar e-mail do pedido #${order.id}: ${error.message}`);
    }
  }
}

main().catch((error) => {
  logger.error(`Worker encerrado: ${error.message}`);
  process.exit(1);
});