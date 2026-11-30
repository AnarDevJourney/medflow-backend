import Joi from 'joi';
import { baseEnvSchema, kafkaBrokers, postgresUrl } from '@medflow/common';

export const envValidationSchema = Joi.object({
  ...baseEnvSchema,
  PORT: Joi.number().default(3007),
  DATABASE_URL: postgresUrl(),
  // Outbox poller + cleanup jobs (BullMQ)
  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .required(),
  KAFKA_BROKERS: kafkaBrokers(),
  // Owner checks: the patient (PATIENT_DOCUMENT), the lab order (LAB_RESULT)
  PATIENT_SERVICE_URL: Joi.string().uri().required(),
  RECORD_SERVICE_URL: Joi.string().uri().required(),

  // MinIO as file-service reaches it (bucket setup, stat, read, remove)
  MINIO_ENDPOINT: Joi.string().hostname().required(),
  MINIO_PORT: Joi.number().port().default(9000),
  MINIO_USE_SSL: Joi.boolean().default(false),
  MINIO_ACCESS_KEY: Joi.string().required(),
  MINIO_SECRET_KEY: Joi.string().required(),
  MINIO_BUCKET: Joi.string()
    .pattern(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/)
    .default('medflow-files'),
  MINIO_REGION: Joi.string().default('us-east-1'),
  // The address the BROWSER uses — the Nginx storage proxy in front of
  // MinIO. Presigned URLs are signed for this host.
  MINIO_PUBLIC_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .required(),

  // Lifetimes of the presigned POST (upload) and GET (download / preview)
  FILE_UPLOAD_URL_TTL_SECONDS: Joi.number()
    .integer()
    .min(30)
    .max(3600)
    .default(300),
  FILE_DOWNLOAD_URL_TTL_SECONDS: Joi.number()
    .integer()
    .min(10)
    .max(600)
    .default(60),
  // Soft-deleted files keep their object this long (DOC 6.8: 30 days)
  FILE_PURGE_AFTER_DAYS: Joi.number().integer().min(0).default(30),
});
