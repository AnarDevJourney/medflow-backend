import Joi from 'joi';
import { baseEnvSchema, kafkaBrokers, postgresUrl } from '@medflow/common';

const serviceUrl = () => Joi.string().uri().required();

export const envValidationSchema = Joi.object({
  ...baseEnvSchema,
  PORT: Joi.number().default(3010),
  DATABASE_URL: postgresUrl(),
  // Job queue, outbox poller, one-time sync download tokens
  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .required(),
  KAFKA_BROKERS: kafkaBrokers(),

  // The services that own the exported tables (internal export API)
  PATIENT_SERVICE_URL: serviceUrl(),
  APPOINTMENT_SERVICE_URL: serviceUrl(),
  BILLING_SERVICE_URL: serviceUrl(),
  STAFF_SERVICE_URL: serviceUrl(),
  NOTIFICATION_SERVICE_URL: serviceUrl(),

  // MinIO as export-service reaches it (bucket, multipart upload, remove)
  MINIO_ENDPOINT: Joi.string().hostname().required(),
  MINIO_PORT: Joi.number().port().default(9000),
  MINIO_USE_SSL: Joi.boolean().default(false),
  MINIO_ACCESS_KEY: Joi.string().required(),
  MINIO_SECRET_KEY: Joi.string().required(),
  MINIO_REGION: Joi.string().default('us-east-1'),
  EXPORT_BUCKET: Joi.string()
    .pattern(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/)
    .default('medflow-exports'),
  // The address the BROWSER uses (Nginx storage proxy); downloads are
  // presigned for this host
  MINIO_PUBLIC_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .required(),

  EXPORT_SYNC_MAX_ROWS: Joi.number().integer().min(0).default(5000),
  EXPORT_MAX_ROWS: Joi.number()
    .integer()
    .min(1)
    .max(1_000_000)
    .default(100_000),
  EXPORT_FILE_TTL_HOURS: Joi.number().integer().min(1).max(720).default(24),
  EXPORT_WORKER_CONCURRENCY: Joi.number().integer().min(1).max(10).default(2),
  EXPORT_MAX_ACTIVE_PER_USER: Joi.number().integer().min(1).max(20).default(3),
  EXPORT_DOWNLOAD_URL_TTL_SECONDS: Joi.number()
    .integer()
    .min(10)
    .max(600)
    .default(60),
  EXPORT_PART_SIZE_MB: Joi.number().integer().min(5).max(64).default(8),
});
