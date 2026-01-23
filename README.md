# Spotify Monthly Wrapped

A monthly recap of your spotify listening history.

A hands-on learning project that recreates a **monthly Spotify Wrapped–style dashboard**, built incrementally to learn **web development, OAuth, APIs, and data modeling**.

This project is structured as a series of modules, each adding new technical concepts and features while explaining **why** each piece exists.


## Project Structure & Learning Modules

## Module 0: Foundation
**Goal:** Set up the project and version control.

- Initialize Git repository
- Create project structure
- Establish development workflow

## Module 1: OAuth and PKCE
**Goal:** Implement secure authentication with Spotify.

- Spotify Developer app setup
- OAuth 2.1 Authorization Code Flow with PKCE
- Handle redirect, state validation, and token exchange
- Store and refresh access tokens
- Call Spotify API to fetch user profile


## Module 2: Calling Spotify API
**Goal:** Safely fetch and display user listening data.

- Build a reusable Spotify API wrapper
- Fetch top tracks using Spotify’s `short_term` and `medium_term` ranges
- Implement pagination and basic rendering
- Add UI controls for time-range switching
