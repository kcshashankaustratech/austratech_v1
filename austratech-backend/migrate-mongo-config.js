import 'dotenv/config';

export default {
  mongodb: { url: process.env.MONGODB_URI, options: {} },
  migrationsDir: 'migrations',
  changelogCollectionName: 'schema_migrations',
  migrationFileExtension: '.js',
  useFileHash: false,
  moduleSystem: 'esm',
};
