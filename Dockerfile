FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dependencies dipasang terlebih dahulu supaya build image bisa memanfaatkan layer cache.
COPY server/package*.json /app/server/
RUN cd /app/server && npm install --omit=dev

# Salin seluruh kode aplikasi.
COPY . /app

WORKDIR /app/server
EXPOSE 3000

# Folder ini hanya tempat sementara saat image dibangun. Isinya tidak pernah
# dipakai untuk produksi: database dan foto harus datang dari volume /data
# supaya tidak hilang setiap kali image dibangun ulang.
RUN mkdir -p /data/uploads

CMD ["npm", "start"]
