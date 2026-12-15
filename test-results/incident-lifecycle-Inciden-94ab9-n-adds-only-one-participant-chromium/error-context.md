# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: incident-lifecycle.spec.ts >> Incident Lifecycle >> double-click join adds only one participant
- Location: tests\e2e\incident-lifecycle.spec.ts:81:3

# Error details

```
Test timeout of 30000ms exceeded.
```

# Page snapshot

```yaml
- generic [ref=e3]:
  - banner [ref=e4]:
    - generic [ref=e5]:
      - heading "Live Incident" [level=1] [ref=e6]
      - generic [ref=e7]: ● LIVE
      - generic [ref=e8]: Running for 1s
    - generic [ref=e9]:
      - button "End Incident" [ref=e10] [cursor=pointer]
      - generic [ref=e11]:
        - generic [ref=e12]: "Invite Link:"
        - textbox [ref=e13]: http://localhost:4010/incident/Tcx5CP_5peBRN1e6poZf8mt3G-5EV8JhNIwWDN0wh_w
        - button "Copy" [ref=e14] [cursor=pointer]
  - main [ref=e15]:
    - complementary [ref=e16]:
      - generic [ref=e17]:
        - heading "Participants" [level=3] [ref=e18]
        - generic [ref=e19]:
          - generic "Total" [ref=e20]: "2"
          - generic "Connected" [ref=e21]: "2"
          - generic "Disconnected" [ref=e22]: "0"
          - generic "Left" [ref=e23]: "0"
      - list [ref=e24]:
        - listitem [ref=e25]:
          - generic [ref=e26]: O
          - generic [ref=e27]:
            - generic [ref=e28]:
              - generic [ref=e29]: Owner
              - generic [ref=e30]: Owner
              - generic [ref=e31]: You
            - generic [ref=e32]:
              - generic "Connected 12:13:08 PM" [ref=e33]: Live
              - generic "Joined 12:13:08 PM" [ref=e34]
        - listitem [ref=e35]:
          - generic [ref=e36]: D
          - generic [ref=e37]:
            - generic [ref=e38]: Double Clicker
            - generic [ref=e40]:
              - generic "Connected 12:13:09 PM" [ref=e41]: Live
              - generic "Joined 12:13:09 PM" [ref=e42]
```