# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- **Nothing stored in `/data`**, and no secret: the StreamSDK API of the
  streamers is unauthenticated on the local network. The configuration (the
  addresses of the streamers, the language) is kept by Gladys.
- **Network**: HTTPS (and HTTP for a StreamSDK device that only serves it) to
  the streamers of the local network only. Their certificate is self-signed, so
  it is accepted without check for them (the address is the identity, as in
  Home Assistant). The artwork of what plays is fetched from the streamer or
  from the streaming service's CDN; an Internet image redirecting into the LAN
  is not followed, and a loopback address is never fetched.
- The streamers can be controlled by anyone on the same network: the
  integration adds no exposure, it opens no port.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
the streamers and their firmware, and the third-party services they play.
