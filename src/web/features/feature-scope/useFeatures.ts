// 機能で絞る。機能の一覧を読み、選んだ機能を覚える（プロジェクトごと）。
// 選んだ機能は、ツリー（その機能のファイルだけ）・読む順・帯の「機能」の行・「変更」タブの「この変更が効くところ」で使う。
// 読み手（URL の一覧・テーブル・画面）とデータの流れもここで読む（帯の「入口」で使う）。
// ファイルが変わったら一覧を読み直す（読めなかったときは前の一覧を使い続ける）。
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import type { FeatureInfo, ReadersResult, SignalInfo } from "../../../shared/types.ts";
import { api } from "../../api/client.ts";
import { useStored } from "../../lib/stored.ts";

export type FeatureState = {
  /** 機能の一覧。読み込み中は null */
  featureList: FeatureInfo[] | null;
  featureError: string;
  /** 絞っている機能。絞っていなければ null */
  feature: FeatureInfo | null;
  setFeature: (id: string | null) => void;
  reloadFeatures: () => Promise<void>;
  /** 読み手（URL・テーブル・画面）。読み込み中・読めなかったときは null */
  readers: ReadersResult | null;
  /** データの流れ。読み込み中・読めなかったときは null */
  signals: SignalInfo[] | null;
};

export function useFeatures(id: string, filesVersion: number): FeatureState {
  const [list, setList] = useState<FeatureInfo[] | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useStored<string>(`icv.feature.${id}`, (raw) => raw ?? "", String);
  const reload = useCallback(
    () =>
      api
        .features(id)
        .then((l) => (setList(l), setError("")))
        .catch((e) => setError((e as Error).message)),
    [id],
  );
  useEffect(() => {
    reload();
  }, [id, filesVersion]);
  const [readers, setReaders] = useState<ReadersResult | null>(null);
  const [signals, setSignals] = useState<SignalInfo[] | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .readers(id)
      .then((r) => alive && setReaders(r))
      .catch(() => alive && setReaders(null));
    api
      .signals(id)
      .then((r) => alive && setSignals(r))
      .catch(() => alive && setSignals(null));
    return () => {
      alive = false;
    };
  }, [id, filesVersion]);
  const feature = useMemo(() => list?.find((f) => f.id === selected) ?? null, [list, selected]);
  return {
    featureList: list,
    featureError: error,
    feature,
    setFeature: (fid) => setSelected(fid ?? ""),
    reloadFeatures: reload,
    readers,
    signals,
  };
}

/** 読む順の、次に読むもの（まだ読んでいない最初のファイル） */
export function nextUnread(f: FeatureInfo | null, reads: Record<string, unknown>, fileSet: Set<string>) {
  return f?.order.find((o) => !reads[o.path] && fileSet.has(o.path)) ?? null;
}
