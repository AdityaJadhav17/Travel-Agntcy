/**
 * Copyright AGNTCY Contributors (https://github.com/agntcy)
 * SPDX-License-Identifier: Apache-2.0
 **/

import { useEffect, useState } from "react"
import {
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useEdgesState,
  Controls,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import "./ReactFlow.css"
import TransportNode from "./Graph/Elements/transportNode"
import CustomEdge from "./Graph/Elements/CustomEdge"
import CustomNode from "./Graph/Elements/CustomNode"
import ModalContainer from "./ModalContainer"
import { travelGraph, updateTransportLabels } from "@/utils/graphConfigs"
import { useModalManager } from "@/hooks/useModalManager"

const proOptions = { hideAttribution: true }

const nodeTypes = {
  transportNode: TransportNode,
  customNode: CustomNode,
}

const edgeTypes = {
  custom: CustomEdge,
}

function MainArea() {
  const [nodesDraggable, setNodesDraggable] = useState(true)
  const [nodesConnectable, setNodesConnectable] = useState(true)

  const {
    activeModal,
    activeNodeData,
    modalPosition,
    handleOpenIdentityModal,
    handleCloseModals,
    handleShowBadgeDetails,
    handleShowPolicyDetails,
    handlePaneClick: modalPaneClick,
  } = useModalManager()

  const [nodes, setNodes, onNodesChange] = useNodesState(travelGraph.nodes)
  const [edges, , onEdgesChange] = useEdgesState(travelGraph.edges)

  useEffect(() => {
    const controller = new AbortController()
    function refresh() {
      if (!document.hidden)
        void updateTransportLabels(setNodes, controller.signal)
    }
    refresh()
    document.addEventListener("visibilitychange", refresh)
    return () => {
      controller.abort()
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [setNodes])

  return (
    <div className="bg-primary-bg order-1 flex h-full w-full flex-none grow flex-col items-start self-stretch p-0">
      <ReactFlow
        nodes={nodes.map((node) => ({
          ...node,
          data: {
            ...node.data,
            onOpenIdentityModal: handleOpenIdentityModal,
            isModalOpen: !!activeModal && activeNodeData?.id === node.id,
          },
        }))}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onPaneClick={modalPaneClick}
        proOptions={proOptions}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.15}
        maxZoom={1.8}
        nodesDraggable={nodesDraggable}
        nodesConnectable={nodesConnectable}
        elementsSelectable={nodesDraggable}
      >
        <Controls
          onInteractiveChange={(interactiveEnabled) => {
            setNodesDraggable(interactiveEnabled)
            setNodesConnectable(interactiveEnabled)
          }}
        />
      </ReactFlow>

      <ModalContainer
        activeModal={activeModal}
        activeNodeData={activeNodeData}
        modalPosition={modalPosition}
        onClose={handleCloseModals}
        onShowBadgeDetails={handleShowBadgeDetails}
        onShowPolicyDetails={handleShowPolicyDetails}
      />
    </div>
  )
}

const MainAreaWithProvider = () => (
  <ReactFlowProvider>
    <MainArea />
  </ReactFlowProvider>
)

export default MainAreaWithProvider
