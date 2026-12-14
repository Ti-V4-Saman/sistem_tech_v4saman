-- ============================================================
-- Migration 014: Monitoramento de Servidores / Droplets (Admin)
-- Credenciais SSH e Webhook Google Chat armazenados com AES-256-GCM
-- ============================================================

CREATE TABLE IF NOT EXISTS `monitored_servers` (
  `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `organization_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `droplet_id` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `host` varchar(180) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `ssh_port` int NOT NULL DEFAULT 22,
  `ssh_user` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'root',
  `auth_type` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'password',
  `encrypted_secret` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `is_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `check_docker` tinyint(1) NOT NULL DEFAULT 1,
  `notes` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_status` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'unknown',
  `last_cpu` decimal(5,2) DEFAULT NULL,
  `last_memory` decimal(5,2) DEFAULT NULL,
  `last_memory_used_gb` decimal(8,2) DEFAULT NULL,
  `last_memory_total_gb` decimal(8,2) DEFAULT NULL,
  `last_disk` decimal(5,2) DEFAULT NULL,
  `last_disk_used_gb` decimal(10,2) DEFAULT NULL,
  `last_disk_total_gb` decimal(10,2) DEFAULT NULL,
  `last_load_1m` decimal(6,2) DEFAULT NULL,
  `last_uptime_seconds` bigint DEFAULT NULL,
  `last_latency_ms` int DEFAULT NULL,
  `last_docker_running` int DEFAULT NULL,
  `last_docker_unhealthy` int NOT NULL DEFAULT 0,
  `last_error` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_checked_at` datetime DEFAULT NULL,
  `consecutive_offline` int NOT NULL DEFAULT 0,
  `consecutive_cpu` int NOT NULL DEFAULT 0,
  `consecutive_memory` int NOT NULL DEFAULT 0,
  `consecutive_disk` int NOT NULL DEFAULT 0,
  `consecutive_docker` int NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_monitored_servers_org` (`organization_id`),
  KEY `idx_monitored_servers_enabled` (`is_enabled`, `last_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `server_health_checks` (
  `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `server_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `cpu_percent` decimal(5,2) DEFAULT NULL,
  `memory_percent` decimal(5,2) DEFAULT NULL,
  `disk_percent` decimal(5,2) DEFAULT NULL,
  `load_1m` decimal(6,2) DEFAULT NULL,
  `latency_ms` int DEFAULT NULL,
  `docker_running` int DEFAULT NULL,
  `docker_unhealthy` int NOT NULL DEFAULT 0,
  `error_message` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `checked_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_server_checks_server_time` (`server_id`, `checked_at`),
  CONSTRAINT `fk_server_checks_server` FOREIGN KEY (`server_id`) REFERENCES `monitored_servers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `server_monitor_incidents` (
  `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `server_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `server_name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `incident_type` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `severity` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'critical',
  `status` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'open',
  `summary` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `metric_value` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `notified` tinyint(1) NOT NULL DEFAULT 0,
  `notified_at` datetime DEFAULT NULL,
  `opened_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `resolved_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_server_incidents_open` (`server_id`, `incident_type`, `status`),
  KEY `idx_server_incidents_opened` (`opened_at`),
  CONSTRAINT `fk_server_incidents_server` FOREIGN KEY (`server_id`) REFERENCES `monitored_servers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `server_monitor_settings` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `monitoring_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `interval_minutes` int NOT NULL DEFAULT 5,
  `offline_threshold_cycles` int NOT NULL DEFAULT 2,
  `sustained_resource_cycles` int NOT NULL DEFAULT 3,
  `disk_critical_percent` int NOT NULL DEFAULT 92,
  `cpu_critical_percent` int NOT NULL DEFAULT 95,
  `memory_critical_percent` int NOT NULL DEFAULT 95,
  `notify_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `encrypted_gchat_webhook` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `gchat_mention_user_id` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `server_monitor_settings` (`id`) VALUES ('default');
