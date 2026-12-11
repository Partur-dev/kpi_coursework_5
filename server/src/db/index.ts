// Підключення до PostgreSQL через Drizzle ORM і типи для роботи з транзакціями
import { drizzle } from 'drizzle-orm/node-postgres';
import { config } from '../config.ts';
import * as schema from './schema.ts';

export const db = drizzle({ connection: config.databaseUrl, schema, casing: 'snake_case' });

export type Database = typeof db;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
/** Через що виконати запит: пул з'єднань або відкрита транзакція. Репозиторії приймають його
 *  необов'язковим параметром — так сервіс об'єднує кілька операцій в одну транзакцію (NFR-06). */
export type Executor = Database | Transaction;

export const transaction = <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => db.transaction(work);
