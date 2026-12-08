/**
 * Dependency versions written into generated projects by the server generators.
 * Latest stable at the time of the last catalog update; see docs/architecture/generator-contracts.md.
 *
 * Each entry was checked with `npm view <pkg> version` on 2026-12-07.
 */
export const serverVersions: Record<string, string> = {
  // Runs the TypeScript scripts (OpenAPI export, TypeORM CLI) without a build step.
  '@swc-node/register': '1.12.1',
  // NestJS
  '@nestjs/common': '12.6.3',
  '@nestjs/core': '12.6.3',
  '@nestjs/platform-express': '12.6.3',
  '@nestjs/testing': '12.6.3',
  '@nestjs/config': '12.1.1',
  '@nestjs/swagger': '12.1.3',
  '@nestjs/terminus': '12.2.0',
  '@nestjs/throttler': '6.8.0',
  '@nestjs/typeorm': '12.0.3',
  '@nestjs/bullmq': '12.0.2',
  'reflect-metadata': '0.2.2',
  rxjs: '7.8.2',
  tslib: '2.9.1',

  // Validation
  'class-validator': '0.15.1',
  'class-transformer': '0.5.1',
  zod: '4.6.7',

  // HTTP hardening and logging (shipped to OpenObserve, docs/observability.md)
  helmet: '8.3.0',
  'nestjs-pino': '5.3.2',
  pino: '10.4.0',
  'pino-http': '11.0.0',
  'pino-pretty': '13.2.0',

  // Data
  typeorm: '1.1.4',
  pg: '8.23.1',
  'better-sqlite3': '13.2.0',
  'dotenv-cli': '11.1.0',

  // Redis and jobs
  ioredis: '6.1.1',
  bullmq: '6.7.13',
  '@bull-board/api': '9.14.0',
  '@bull-board/express': '9.14.0',
  '@bull-board/nestjs': '9.14.0',

  // Storage
  '@aws-sdk/client-s3': '3.1185.0',
};
