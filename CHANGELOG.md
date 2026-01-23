## [v0.2.0] - 2025-10-26
### Added
- Complete OAuth 2.1 PKCE flow (authorize → callback → token → refresh)
- Error & denied-login handling
- Access/refresh token storage & expiry countdown
- Logout + auth-button toggling UI
- Debug logging for callback flow
- Version control integration with signed commits and tags

### Fixed
- State mismatch checks on callback
- Double-exchange redirect race conditions

## [v0.1.0] - 2025-10-26
### Added
- Created Foundation for the project

### Fixed
- Fixed README structure