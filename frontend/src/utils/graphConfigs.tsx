/**
 * Copyright AGNTCY Contributors (https://github.com/agntcy)
 * SPDX-License-Identifier: Apache-2.0
 *
 **/

import { Plane, Hotel, MapPin } from "lucide-react"
import { Node, Edge } from "@xyflow/react"
import supervisorIcon from "@/assets/supervisor.png"
import { logger } from "./logger"
import urlsConfig from "./urls.json"
import { travelApiUrl } from "./travelApi"
export const travelGraph: { nodes: Node[]; edges: Edge[] } = {
  nodes: [
    // Travel Supervisor Node - Main agent
    {
      id: "supervisor",
      type: "customNode",
      data: {
        icon: (
          <img
            src={supervisorIcon}
            alt="Supervisor Icon"
            className="dark-icon h-4 w-4 object-contain"
          />
        ),
        label1: "Travel Agent",
        label2: "Supervisor",
        handles: "source",
        verificationStatus: "verified",
        hasBadgeDetails: true,
        hasPolicyDetails: true,
        // GitHub link - update this to point to travel supervisor
        githubLink: `${urlsConfig.github.baseUrl}/agents/supervisors/travel`,
        agentDirectoryLink: urlsConfig.agentDirectory.baseUrl,
      },
      position: { x: 450, y: 80 },
    },
    // Transport Node - Shows NATS/SLIM transport
    {
      id: "transport",
      type: "transportNode",
      data: {
        label: "Transport",
        githubLink: `${urlsConfig.github.appSdkBaseUrl}${urlsConfig.github.transports.general}`,
      },
      position: { x: 350, y: 280 },
    },
    // Flight Search Agent Node - A2A Server
    {
      id: "flight",
      type: "customNode",
      data: {
        icon: <Plane className="dark-icon h-4 w-4" />,
        label1: "Flight Agent",
        label2: "A2A Server",
        handles: "target",
        // A2A agent - verified
        verificationStatus: "verified",
        githubLink: `${urlsConfig.github.baseUrl}/agents/flight`,
        agentDirectoryLink: urlsConfig.agentDirectory.baseUrl,
      },
      position: { x: 250, y: 480 }, // Left position for 3-agent layout
    },
    // Hotel Search Agent Node - A2A Server
    {
      id: "hotel",
      type: "customNode",
      data: {
        icon: <Hotel className="dark-icon h-4 w-4" />,
        label1: "Hotel Agent",
        label2: "A2A Server",
        handles: "target",
        // A2A agent - verified
        verificationStatus: "verified",
        githubLink: `${urlsConfig.github.baseUrl}/agents/hotel`,
        agentDirectoryLink: urlsConfig.agentDirectory.baseUrl,
      },
      position: { x: 450, y: 480 },
    },
    // Activity Search Agent Node - A2A Server
    {
      id: "activity",
      type: "customNode",
      data: {
        icon: <MapPin className="dark-icon h-4 w-4" />,
        label1: "Activity Agent",
        label2: "A2A Server",
        handles: "target",
        // A2A agent - verified
        verificationStatus: "verified",
        githubLink: `${urlsConfig.github.baseUrl}/agents/activity`,
        agentDirectoryLink: urlsConfig.agentDirectory.baseUrl,
      },
      position: { x: 650, y: 480 },
    },
  ],
  edges: [
    // Supervisor to Transport
    {
      id: "supervisor-transport",
      source: "supervisor",
      target: "transport",
      targetHandle: "top",
      data: { label: "A2A" },
      type: "custom",
    },
    // Transport to Flight Agent (A2A)
    {
      id: "transport-flight",
      source: "transport",
      target: "flight",
      sourceHandle: "bottom_left",
      data: { label: "A2A" }, // A2A protocol over NATS
      type: "custom",
    },
    // Transport to Hotel Agent (A2A) - uses bottom_center handle for middle position
    {
      id: "transport-hotel",
      source: "transport",
      target: "hotel",
      sourceHandle: "bottom_center",
      data: { label: "A2A" }, // A2A protocol over NATS
      type: "custom",
    },
    // Transport to Activity Agent (A2A)
    {
      id: "transport-activity",
      source: "transport",
      target: "activity",
      sourceHandle: "bottom_right",
      data: { label: "A2A" }, // A2A protocol over NATS
      type: "custom",
    },
  ],
}
export const updateTransportLabels = async (
  setNodes: (updater: (nodes: Node[]) => Node[]) => void,
  signal: AbortSignal,
): Promise<void> => {
  try {
    const response = await fetch(`${travelApiUrl}/transport/config`, {
      credentials: "include",
      signal,
    })
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }
    const data = await response.json()
    const transport = data.transport

    const transportUrls = urlsConfig.github.transports.regular
    // Update transport node label
    setNodes((nodes) =>
      nodes.map((node) =>
        node.id === "transport"
          ? {
              ...node,
              data: {
                ...node.data,
                label: `Transport: ${transport}`,
                githubLink:
                  transport === "SLIM"
                    ? `${urlsConfig.github.appSdkBaseUrl}${transportUrls.slim}`
                    : transport === "NATS"
                      ? `${urlsConfig.github.appSdkBaseUrl}${transportUrls.nats}`
                      : `${urlsConfig.github.appSdkBaseUrl}${urlsConfig.github.transports.general}`,
              },
            }
          : node,
      ),
    )
  } catch (error) {
    if (!signal.aborted) logger.apiError("/transport/config", error)
  }
}
