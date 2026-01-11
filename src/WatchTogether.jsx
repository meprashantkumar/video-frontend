import React, { useState, useRef, useEffect } from "react";
import { Video, Users, Film, Copy, Check, Play, Pause } from "lucide-react";

const WatchTogether = () => {
  const [roomId, setRoomId] = useState("");
  const [username, setUsername] = useState("");
  const [joined, setJoined] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [tempVideoUrl, setTempVideoUrl] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [users, setUsers] = useState([]);
  const [connectionStatus, setConnectionStatus] = useState("disconnected");

  const videoRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const peerConnectionRef = useRef(null);
  const wsRef = useRef(null);
  const isInitiatorRef = useRef(false);

  // WebSocket connection
  useEffect(() => {
    const ws = new WebSocket("wss://video-app-l5g7.onrender.com");
    wsRef.current = ws;

    ws.onopen = () => {
      console.log("✅ Connected to WebSocket server");
      setConnectionStatus("connected");
    };

    ws.onerror = (error) => {
      console.error("❌ WebSocket error:", error);
      setConnectionStatus("error");
    };

    ws.onclose = () => {
      console.log("🔌 WebSocket disconnected");
      setConnectionStatus("disconnected");
    };

    ws.onmessage = async (event) => {
      const data = JSON.parse(event.data);
      console.log("📨 Received:", data.type);

      switch (data.type) {
        case "user-joined":
          console.log("👥 Users:", data.users);
          setUsers(data.users);
          // If we're the first user and second user joins, we initiate
          if (data.users.length === 2 && data.users[0] === username) {
            console.log("🎬 Initiating WebRTC connection...");
            isInitiatorRef.current = true;
            await setupWebRTC(true);
          }
          break;

        case "user-left":
          console.log("👋 User left");
          setUsers(data.users);
          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = null;
          }
          if (peerConnectionRef.current) {
            peerConnectionRef.current.close();
            peerConnectionRef.current = null;
          }
          break;

        case "offer":
          console.log("📞 Received offer");
          await handleOffer(data.offer);
          break;

        case "answer":
          console.log("✅ Received answer");
          await handleAnswer(data.answer);
          break;

        case "ice-candidate":
          console.log("🧊 Received ICE candidate");
          await handleIceCandidate(data.candidate);
          break;

        case "video-sync":
          if (videoRef.current && !data.fromSelf) {
            console.log("🔄 Syncing video:", data.currentTime, data.isPlaying);
            videoRef.current.currentTime = data.currentTime;
            setIsPlaying(data.isPlaying);
            if (data.isPlaying) {
              videoRef.current
                .play()
                .catch((e) => console.log("Play error:", e));
            } else {
              videoRef.current.pause();
            }
          }
          break;

        case "video-url-update":
          console.log("🎥 New video URL:", data.url);
          setVideoUrl(data.url);
          break;

        case "error":
          alert(data.message);
          break;
      }
    };

    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
      ws.close();
    };
  }, [username]);

  const setupWebRTC = async (isInitiator) => {
    try {
      console.log("🎥 Requesting camera and microphone...");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
        audio: true,
      });

      console.log("✅ Got media stream");
      localStreamRef.current = stream;

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      const configuration = {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
        ],
      };

      const pc = new RTCPeerConnection(configuration);
      peerConnectionRef.current = pc;

      // Add local stream tracks to peer connection
      stream.getTracks().forEach((track) => {
        console.log("➕ Adding track:", track.kind);
        pc.addTrack(track, stream);
      });

      // Handle incoming tracks
      pc.ontrack = (event) => {
        console.log("📺 Received remote track:", event.track.kind);
        if (remoteVideoRef.current && event.streams[0]) {
          remoteVideoRef.current.srcObject = event.streams[0];
        }
      };

      // Handle ICE candidates
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          console.log("🧊 Sending ICE candidate");
          wsRef.current.send(
            JSON.stringify({
              type: "ice-candidate",
              candidate: event.candidate,
              roomId,
            })
          );
        }
      };

      pc.onconnectionstatechange = () => {
        console.log("🔗 Connection state:", pc.connectionState);
      };

      pc.oniceconnectionstatechange = () => {
        console.log("🧊 ICE state:", pc.iceConnectionState);
      };

      // If initiator, create and send offer
      if (isInitiator) {
        console.log("📤 Creating offer...");
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        wsRef.current.send(
          JSON.stringify({
            type: "offer",
            offer,
            roomId,
          })
        );
        console.log("✅ Offer sent");
      }
    } catch (error) {
      console.error("❌ Error setting up WebRTC:", error);
      alert(
        "Could not access camera/microphone. Please grant permissions and try again."
      );
    }
  };

  const handleOffer = async (offer) => {
    try {
      console.log("📥 Handling offer...");
      await setupWebRTC(false);
      await peerConnectionRef.current.setRemoteDescription(
        new RTCSessionDescription(offer)
      );

      const answer = await peerConnectionRef.current.createAnswer();
      await peerConnectionRef.current.setLocalDescription(answer);

      wsRef.current.send(
        JSON.stringify({
          type: "answer",
          answer,
          roomId,
        })
      );
      console.log("✅ Answer sent");
    } catch (error) {
      console.error("❌ Error handling offer:", error);
    }
  };

  const handleAnswer = async (answer) => {
    try {
      await peerConnectionRef.current.setRemoteDescription(
        new RTCSessionDescription(answer)
      );
      console.log("✅ Answer set");
    } catch (error) {
      console.error("❌ Error handling answer:", error);
    }
  };

  const handleIceCandidate = async (candidate) => {
    try {
      if (peerConnectionRef.current) {
        await peerConnectionRef.current.addIceCandidate(
          new RTCIceCandidate(candidate)
        );
      }
    } catch (error) {
      console.error("❌ Error adding ICE candidate:", error);
    }
  };

  const joinRoom = () => {
    if (
      roomId &&
      username &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      console.log("🚪 Joining room:", roomId);
      wsRef.current.send(
        JSON.stringify({
          type: "join-room",
          roomId,
          username,
        })
      );
      setJoined(true);
    } else {
      alert("Please wait for connection to establish");
    }
  };

  const createRoom = () => {
    const newRoomId = Math.random().toString(36).substring(2, 9).toUpperCase();
    setRoomId(newRoomId);
  };

  const copyRoomId = () => {
    navigator.clipboard.writeText(roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleVideoUrlSubmit = () => {
    if (tempVideoUrl) {
      console.log("📤 Sending video URL");
      wsRef.current.send(
        JSON.stringify({
          type: "video-url-update",
          url: tempVideoUrl,
          roomId,
        })
      );
      setVideoUrl(tempVideoUrl);
    }
  };

  const togglePlayPause = () => {
    if (videoRef.current) {
      const newPlayState = !isPlaying;

      if (newPlayState) {
        videoRef.current.play();
      } else {
        videoRef.current.pause();
      }

      setIsPlaying(newPlayState);

      wsRef.current.send(
        JSON.stringify({
          type: "video-sync",
          currentTime: videoRef.current.currentTime,
          isPlaying: newPlayState,
          roomId,
          fromSelf: true,
        })
      );
    }
  };

  const handleVideoSeek = () => {
    if (videoRef.current) {
      wsRef.current.send(
        JSON.stringify({
          type: "video-sync",
          currentTime: videoRef.current.currentTime,
          isPlaying,
          roomId,
          fromSelf: true,
        })
      );
    }
  };

  if (!joined) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-900 via-blue-900 to-indigo-900 flex items-center justify-center p-4">
        <div className="bg-white/10 backdrop-blur-lg rounded-2xl p-8 max-w-md w-full shadow-2xl border border-white/20">
          <div className="flex items-center justify-center mb-6">
            <Film className="w-12 h-12 text-purple-300 mr-3" />
            <h1 className="text-3xl font-bold text-white">Watch Together</h1>
          </div>

          <div className="mb-4 text-center">
            <span
              className={`inline-block px-3 py-1 rounded-full text-sm ${
                connectionStatus === "connected"
                  ? "bg-green-500/20 text-green-300"
                  : connectionStatus === "error"
                  ? "bg-red-500/20 text-red-300"
                  : "bg-yellow-500/20 text-yellow-300"
              }`}
            >
              {connectionStatus === "connected"
                ? "✓ Connected"
                : connectionStatus === "error"
                ? "✗ Connection Error"
                : "⟳ Connecting..."}
            </span>
          </div>

          <div className="space-y-4">
            <input
              type="text"
              placeholder="Your name"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-4 py-3 rounded-lg bg-white/20 border border-white/30 text-white placeholder-white/60 focus:outline-none focus:ring-2 focus:ring-purple-400"
            />

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Room ID"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.toUpperCase())}
                className="flex-1 px-4 py-3 rounded-lg bg-white/20 border border-white/30 text-white placeholder-white/60 focus:outline-none focus:ring-2 focus:ring-purple-400"
              />
              {roomId && (
                <button
                  onClick={copyRoomId}
                  className="px-4 py-3 bg-white/20 rounded-lg hover:bg-white/30 transition-colors"
                >
                  {copied ? (
                    <Check className="w-5 h-5 text-green-300" />
                  ) : (
                    <Copy className="w-5 h-5 text-white" />
                  )}
                </button>
              )}
            </div>

            <button
              onClick={createRoom}
              className="w-full px-4 py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-semibold transition-colors"
            >
              Create New Room
            </button>

            <button
              onClick={joinRoom}
              disabled={
                !roomId || !username || connectionStatus !== "connected"
              }
              className="w-full px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Join Room
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-900 p-4">
      <div className="max-w-7xl mx-auto">
        <div className="bg-gray-800 rounded-lg p-4 mb-4 flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <Film className="w-6 h-6 text-purple-400" />
            <span className="text-white font-semibold">Room: {roomId}</span>
            <button
              onClick={copyRoomId}
              className="px-3 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded text-sm transition-colors"
            >
              {copied ? "Copied!" : "Copy ID"}
            </button>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-400" />
              <span className="text-white">{users.length}/2</span>
            </div>
            <span className="text-xs text-green-400">● Connected</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-3 space-y-4">
            <div className="bg-black rounded-lg overflow-hidden aspect-video relative">
              {videoUrl ? (
                <>
                  <video
                    ref={videoRef}
                    src={videoUrl}
                    className="w-full h-full"
                    onSeeked={handleVideoSeek}
                    onLoadedMetadata={() => console.log("Video loaded")}
                    onError={(e) => console.error("Video error:", e)}
                  />
                  <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2">
                    <button
                      onClick={togglePlayPause}
                      className="bg-purple-600 hover:bg-purple-700 text-white rounded-full p-4 shadow-lg transition-colors"
                    >
                      {isPlaying ? (
                        <Pause className="w-6 h-6" />
                      ) : (
                        <Play className="w-6 h-6" />
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <div className="w-full h-full flex items-center justify-center text-gray-400">
                  <div className="text-center">
                    <Video className="w-16 h-16 mx-auto mb-4 opacity-50" />
                    <p className="text-lg">
                      Enter a video URL to start watching
                    </p>
                    <p className="text-sm mt-2 text-gray-500">
                      Use direct MP4 links only
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-gray-800 rounded-lg p-4">
              <label className="text-white text-sm mb-2 block">
                Video URL (Direct MP4 link)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  placeholder="https://example.com/video.mp4"
                  value={tempVideoUrl}
                  onChange={(e) => setTempVideoUrl(e.target.value)}
                  className="flex-1 px-4 py-2 rounded bg-gray-700 border border-gray-600 text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
                <button
                  onClick={handleVideoUrlSubmit}
                  className="px-6 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded font-semibold transition-colors"
                >
                  Load Video
                </button>
              </div>
              <p className="text-xs text-gray-400 mt-2">
                💡 Try:
                https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="bg-gray-800 rounded-lg p-4">
              <h3 className="text-white font-semibold mb-3 flex items-center gap-2">
                <Video className="w-5 h-5 text-purple-400" />
                You ({username})
              </h3>
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="w-full rounded-lg bg-gray-900 aspect-video object-cover"
              />
            </div>

            <div className="bg-gray-800 rounded-lg p-4">
              <h3 className="text-white font-semibold mb-3 flex items-center gap-2">
                <Video className="w-5 h-5 text-blue-400" />
                {users.length > 1
                  ? users.find((u) => u !== username) || "Friend"
                  : "Waiting..."}
              </h3>
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="w-full rounded-lg bg-gray-900 aspect-video object-cover"
              />
              {users.length < 2 && (
                <p className="text-gray-400 text-sm mt-2 text-center">
                  Waiting for friend to join...
                </p>
              )}
            </div>

            <div className="bg-gray-800 rounded-lg p-4">
              <h3 className="text-white font-semibold mb-2">Users in Room</h3>
              <div className="space-y-2">
                {users.map((user, idx) => (
                  <div
                    key={idx}
                    className="text-gray-300 text-sm flex items-center gap-2"
                  >
                    <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                    {user} {user === username && "(You)"}
                  </div>
                ))}
                {users.length < 2 && (
                  <div className="text-gray-500 text-sm flex items-center gap-2">
                    <div className="w-2 h-2 bg-gray-600 rounded-full"></div>
                    Empty slot
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WatchTogether;
