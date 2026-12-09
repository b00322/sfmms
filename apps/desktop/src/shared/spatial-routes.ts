import type { MissionTrack, ZoneDef } from './contracts';
import { buildTrackFlowGraph, type FlowEdge } from './flow-graph';

export type RouteKind = 'incoming' | 'outgoing' | 'violate' | 'activeTrack' | 'otherTrack';
export type SpatialRoute = {
  sourceZoneId: string;
  targetZoneId: string;
  trackIndex: number;
  kind: RouteKind;
  edgeKind: FlowEdge['kind'];
};

export function buildSpatialRoutes(tracks: MissionTrack[], zones: ZoneDef[], stage: string,
  activeTrackId: string | null, hiddenTrackIds: string[], selected?: { trackId: string; uid: string }): SpatialRoute[] {
  const localZones = zones.filter(zone => zone.areas.some(area => area.stage === stage && area.type !== 'stage'));
  return tracks.flatMap((track, trackIndex) => {
    const active = track.id === activeTrackId;
    if ((!active && !track.enabled) || hiddenTrackIds.includes(track.id)) return [];
    const graph = buildTrackFlowGraph(track, localZones);
    const zoneIds = new Map(graph.nodes.map(node => [node.checkpoint.uid, node.zone?.id]));
    return graph.edges.flatMap(edge => {
      const sourceZoneId = zoneIds.get(edge.source);
      const targetZoneId = zoneIds.get(edge.target);
      if (!sourceZoneId || !targetZoneId || sourceZoneId === targetZoneId) return [];
      const incoming = selected?.trackId === track.id && selected.uid === edge.target;
      const outgoing = selected?.trackId === track.id && selected.uid === edge.source;
      let kind: RouteKind = active ? 'activeTrack' : 'otherTrack';
      if (edge.kind === 'violate' && (incoming || outgoing)) kind = 'violate';
      else if (incoming) kind = 'incoming';
      else if (outgoing) kind = 'outgoing';
      return [{ sourceZoneId, targetZoneId, trackIndex, kind, edgeKind: edge.kind }];
    });
  });
}
