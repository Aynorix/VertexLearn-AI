#!/usr/bin/env bash
# VertexLearn AI: initial setup
set -e

echo "=== VertexLearn AI Setup ==="

# Generate nginx TLS certificates
bash infra/nginx/generate-certs.sh

# Install Python dependencies
echo "Installing Python dependencies..."
python -m pip install -r services/requirements.txt

# Install Node dependencies
echo "Installing Node dependencies..."
npm ci
npm ci --prefix gateway
npm ci --prefix frontend

# Seed Excel data
echo "Seeding data..."
npm run seed

echo ""
echo "Setup complete. Run 'docker compose up -d' or 'npm run dev' to start."
echo "Demo accounts (password: Demo1234):"
echo "  student@vertexlearn.ai"
echo "  instructor@vertexlearn.ai"
echo "  admin@vertexlearn.ai"