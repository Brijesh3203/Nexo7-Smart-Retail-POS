import { PrismaClient } from '@prisma/client';
import { seedDatabase } from '../src/services/seedService';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Nexo7 Smart Retail POS demo database...');
  await seedDatabase(prisma);
  console.log('Demo seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
