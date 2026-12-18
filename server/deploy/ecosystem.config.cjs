// PM2 sebagai alternatif systemd (pada Windows atau hosting panel).
//
//   npm i -g pm2
//   pm2 start ecosystem.config.js
//   pm2 save && pm2 startup
//
// ecosystem.config.js

const Shared = {
  cwd: __dirname,
  script: 'src/index.js',
  instances: 1,
  exec_mode: 'fork',
  autorestart: true,
  max_memory_restart: '300M',
  // SQLite lebih aman ditulis satu proses saja.
  kill_timeout: 5000,
  time: true,
};

module.exports = {
  apps: [
    {
      ...Shared,
      name: 'uang-kas',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 3000,
        COOKIE_SECURE: 'true',
        TRUST_PROXY: 'true',
        DEMO_LOGIN: 'false',
      },
    },
  ],
};