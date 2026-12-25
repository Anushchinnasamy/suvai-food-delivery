-- Suvai one-time database setup (local PostgreSQL, no Docker).
-- Run once:  psql -U postgres -f db/create-databases.sql
-- Flyway creates the tables inside each database on first service start.
CREATE DATABASE auth_db;
CREATE DATABASE catalog_db;
-- Phase 3-4 services:
CREATE DATABASE cart_db;
CREATE DATABASE order_db;
CREATE DATABASE payment_db;
CREATE DATABASE tracking_db;
CREATE DATABASE notification_db;
CREATE DATABASE profile_db;
