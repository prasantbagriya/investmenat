# Multi-stage Dockerfile for high-performance React SPA serving

# Phase 1: Dependency settlement & static compilation build
FROM node:20-alpine AS builder
WORKDIR /app

# Install absolute dependencies
COPY package*.json ./
RUN npm ci

# Copy full source and compile production artifacts
COPY . .
RUN npm run build

# Phase 2: Lightweight static container assembly
FROM nginx:1.27-alpine
COPY --from=builder /app/dist /usr/share/nginx/html
RUN printf 'server {\n  listen 80;\n  server_name _;\n  root /usr/share/nginx/html;\n  index index.html;\n  add_header X-Content-Type-Options "nosniff" always;\n  add_header X-Frame-Options "DENY" always;\n  add_header Referrer-Policy "strict-origin-when-cross-origin" always;\n  location ~ /\\. { deny all; }\n  location / { try_files $uri $uri/ /index.html; }\n}\n' > /etc/nginx/conf.d/default.conf

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null 2>&1 || exit 1

# Port exposure
EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
