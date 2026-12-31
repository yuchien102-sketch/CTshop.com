// 抽獎開獎
import { randomInt } from 'crypto';

export async function drawDueRaffles(db: any) {
  for (const raffle of await db.raffle.findMany({ where: { drawnAt: null, drawAt: { lte: new Date() } } })) {
    await db.$transaction(async (tx: any) => {
      const claimed = await tx.raffle.updateMany({ where: { id: raffle.id, drawnAt: null }, data: { drawnAt: new Date() } });
      if (claimed.count !== 1) return;
      const pool = await tx.raffleEntry.findMany({ where: { raffleId: raffle.id } });
      for (let i = 0; i < raffle.quantity && pool.length; i++) {
        const [winner] = pool.splice(randomInt(pool.length), 1);
        await tx.raffleEntry.update({ where: { id: winner.id }, data: { won: true } });
        await tx.userNotification.create({ data: { userId: winner.userId, type: 'RAFFLE_WON', title: '恭喜中獎', body: `${raffle.title}：${raffle.prize}，客服會人工發送禮物`, targetUrl: '/raffles' } });
      }
    }).catch((e: any) => console.error('draw failed', raffle.id, e.message));
  }
}
