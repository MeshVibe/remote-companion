---
name: remote-companion
description: Mobile companion app for the MeshVibe ecosystem
cli: companion
version: 0.1.0
data_dir: ~/mesh-vibe/data/remote-companion
health_check: companion status
depends_on:
  - vault
---

RemoteCompanion is an Expo/React Native mobile app that interfaces with the MeshVibe ecosystem. Supports both direct Claude API access and server-mediated connections.
