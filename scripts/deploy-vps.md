# VPS Deployment Guide for Karabol API

## Prerequisites
- SSH key at `/root/.ssh/id_ed25519_bolivamos`
- VPS IP: `62.171.137.90`
- User: `ubuntu` (or configured user)

## Steps

### 1. SSH to VPS
```bash
ssh -i /root/.ssh/id_ed25519_bolivamos -o IdentitiesOnly=yes ubuntu@62.171.137.90
```

### 2. Clone/Pull the repository
```bash
cd /srv/karaoke  # or desired directory
git clone git@github.com:hudsonargollo/karabol.git .  # if fresh clone
git pull origin main  # if already cloned
```

### 3. Edit environment variables
```bash
cp infra/.env.example infra/.env
# Edit infra/.env with real secrets:
# - POSTGRES_PASSWORD
# - DATABASE_URL (if different)
# - REDIS_URL (if different)
# - JWT_SECRET
# - APP_ENCRYPTION_KEY
# - YOUTUBE_API_KEY
# - GOOGLE_CLIENT_ID
# - GOOGLE_CLIENT_SECRET
```

### 4. Build and deploy
```bash
# Install dependencies
npm install

# Build API
npm run build --workspace=apps/api

# Deploy Docker stack
docker stack deploy -c infra/stack.yml karaoke
```

### 5. Update DNS
In Cloudflare dashboard:
- Point `karaoke.clubemkt.digital` A-record to `62.171.137.90`
- Ensure `karabol.clubemkt.digital` also points correctly

### 6. Verify deployment
```bash
# Check if API is running
curl -I https://karaoke.clubemkt.digital/health

# Should return CORS headers for your frontend origin
```

## Firewall Notes
Ensure VPS firewall allows:
- Port 80 (HTTP) - nginx proxy
- Or configure SSL termination with Let's Encrypt

## Troubleshooting

### API not responding
- Check Docker containers: `docker service ls`
- Check logs: `docker service logs karaoke_api`

### CORS errors
- Verify `ALLOWED_ORIGINS` in `apps/api/src/app.ts` includes:
  - `https://karabol.clubemkt.digital`
  - `https://karaoke.clubemkt.digital`

### WebSocket connection issues
- Ensure Socket.io path `/socket.io/` is accessible
- Check nginx proxy config in `infra/nginx/nginx.conf`