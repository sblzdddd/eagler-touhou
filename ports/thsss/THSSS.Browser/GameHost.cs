using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Windows.Forms;
using SlimDX.Audio;
using SlimDX.DirectInput;
using SlimDX.Gl;
using Shooting;

namespace Thsss.Browser
{
	public static partial class GameHost
	{
		private static Game_Main game;

		private static int frame;

		private static bool unlockFps;

		private static bool exited;

		private static bool exitNotified;

		private static readonly Dictionary<string, string> hashes = new Dictionary<string, string>();

		public static int NetplaySeed = -1;

		public static void SetNetplaySeed(int seed)
		{
			NetplaySeed = seed;
		}

		public static int NetplayPlayers = 1;

		public static int NetplayDifficulty;

		public static int StageFrame { get; private set; } = -1;

		private static int previousSeat0;

		private static int previousSeat1;

		private static int previousSeat2;

		private static readonly int[] seatCharacters = new int[3];

		private static readonly int[] seatShots = new int[3];

		private static readonly KeyClass[] seatKeys = new KeyClass[3];

		private static readonly HashSet<BaseMyPlane> ghosts = new HashSet<BaseMyPlane>();

		private static readonly Dictionary<BaseMyPlane, PointF> ghostAnchor = new Dictionary<BaseMyPlane, PointF>();

		private static readonly Dictionary<BaseMyPlane, int> ghostPhase = new Dictionary<BaseMyPlane, int>();

		private static readonly int[] lifeTaps = new int[3];

		private static readonly int[] lifeTapFrame = new int[3];

		private static readonly int[] powerTaps = new int[3];

		private static readonly int[] powerTapFrame = new int[3];

		private static readonly bool[] shiftHeld = new bool[3];

		private static readonly bool[] shotHeld = new bool[3];

		private static readonly ConditionalWeakTable<BaseItem, BaseMyPlane> powerHomes = new ConditionalWeakTable<BaseItem, BaseMyPlane>();

		private static int wipeFrame = -1;

		private static bool stageCleared;

		private static int netplayLocal;

		private static readonly Dictionary<BaseMyPlane, int> deaths = new Dictionary<BaseMyPlane, int>();

		public static bool Challenge { get; private set; }

		public static bool ChallengeKeepBullets { get; private set; }

		public static bool RemoveBullets => !Challenge || !ChallengeKeepBullets;

		private static bool restartEdge;

		private static readonly System.Runtime.CompilerServices.ConditionalWeakTable<StageDataPackage, List<BaseMyPlane>> allies = new System.Runtime.CompilerServices.ConditionalWeakTable<StageDataPackage, List<BaseMyPlane>>();

		private static StageDataPackage activeStage;

		private static int drivingSeat = -1;

		private static BaseMyPlane driving;

		public static void SetNetplayRoster(int players, int character0, int shot0, int character1, int shot1, int character2, int shot2)
		{
			NetplayPlayers = players < 1 ? 1 : (players > 3 ? 3 : players);
			seatCharacters[0] = character0;
			seatShots[0] = shot0;
			seatCharacters[1] = character1;
			seatShots[1] = shot1;
			seatCharacters[2] = character2;
			seatShots[2] = shot2;
		}

		public static void SetNetplayCourse(int difficulty)
		{
			NetplayDifficulty = difficulty < 0 ? 0 : (difficulty > 5 ? 5 : difficulty);
		}

		public static void SetNetplayLocal(int seat)
		{
			netplayLocal = seat < 0 ? 0 : (seat > 2 ? 2 : seat);
		}

		public static void SettleLocal()
		{
			NetplayPlayers = 1;
			if (game != null)
			{
				game.SettleLocal();
			}
		}

		public static void RewindMatch()
		{
			ghosts.Clear();
			ghostAnchor.Clear();
			ghostPhase.Clear();
			Array.Clear(lifeTaps, 0, lifeTaps.Length);
			Array.Clear(lifeTapFrame, 0, lifeTapFrame.Length);
			Array.Clear(powerTaps, 0, powerTaps.Length);
			Array.Clear(powerTapFrame, 0, powerTapFrame.Length);
			Array.Clear(shiftHeld, 0, shiftHeld.Length);
			Array.Clear(shotHeld, 0, shotHeld.Length);
			powerHomes.Clear();
			allies.Clear();
			wipeFrame = -1;
			stageCleared = false;
			deaths.Clear();
			previousSeat0 = 0;
			previousSeat1 = 0;
			previousSeat2 = 0;
			restartEdge = false;
			activeStage = null;
			drivingSeat = -1;
			driving = null;
			frame = 0;
			StageFrame = -1;
			if (game != null)
			{
				game.RewindToSplash();
			}
		}

		public static bool ConsumeRestart()
		{
			if (NetplayPlayers <= 1 || !restartEdge)
			{
				return false;
			}
			restartEdge = false;
			return true;
		}

		public static void RestartCoop(StageDataPackage menuStage)
		{
			int mixed = unchecked((NetplaySeed < 0 ? 1 : NetplaySeed) * 16777619 ^ frame ^ 0x6C62272E);
			if (mixed == 0)
			{
				mixed = 1;
			}
			NetplaySeed = mixed;
			ghosts.Clear();
			ghostAnchor.Clear();
			ghostPhase.Clear();
			wipeFrame = -1;
			stageCleared = false;
			deaths.Clear();
			for (int i = 0; i < 3; i++)
			{
				lifeTaps[i] = 0;
				powerTaps[i] = 0;
				shiftHeld[i] = false;
				shotHeld[i] = false;
			}
			OpenCoopStage(menuStage);
		}

		public static Color PlaneTint(BaseMyPlane plane)
		{
			if (NetplayPlayers <= 1 || plane == null)
			{
				return Color.White;
			}
			BaseMyPlane local = SeatAt(activeStage, netplayLocal);
			if (local == null || object.ReferenceEquals(local, plane))
			{
				return Color.White;
			}
			float dx = plane.OriginalPosition.X - local.OriginalPosition.X;
			float dy = plane.OriginalPosition.Y - local.OriginalPosition.Y;
			if (dx * dx + dy * dy > 6400f)
			{
				return Color.White;
			}
			return Color.FromArgb(96, Color.White);
		}

		public static void ShowSeatCenters(StageDataPackage stage)
		{
			if (stage == null || stage.MyPlane == null)
			{
				return;
			}
			if (NetplayPlayers <= 1)
			{
				stage.MyPlane.ShowCenter();
				return;
			}
			ForEachSeat(stage, (plane) => plane.ShowCenter());
		}

		internal static void DrawGestures(BaseStage view)
		{
			StageDataPackage stage = view != null ? view.StageData : null;
			if (NetplayPlayers <= 1 || stage == null)
			{
				return;
			}
			int count = SeatCount(stage);
			for (int i = 0; i < count; i++)
			{
				BaseMyPlane plane = SeatAt(stage, i);
				if (plane == null)
				{
					continue;
				}
				string label = null;
				if (lifeTaps[i] >= 3)
				{
					label = "L " + lifeTaps[i] + "/5";
				}
				else if (powerTaps[i] >= 3)
				{
					label = "P " + powerTaps[i] + "/5";
				}
				if (label == null)
				{
					continue;
				}
				view.DrawText(label, new Point((int)plane.OriginalPosition.X - 18, (int)plane.OriginalPosition.Y - 40));
			}
		}

		private static BaseMyPlane SeatAt(StageDataPackage stage, int seat)
		{
			if (stage == null || stage.MyPlane == null)
			{
				return null;
			}
			if (seat <= 0)
			{
				return stage.MyPlane;
			}
			List<BaseMyPlane> roster;
			if (!allies.TryGetValue(stage, out roster) || seat - 1 >= roster.Count)
			{
				return null;
			}
			return roster[seat - 1];
		}

		public static void OpenCoopStage(StageDataPackage menuStage)
		{
			if (menuStage == null || NetplayPlayers <= 1)
			{
				return;
			}
			bool extra = NetplayDifficulty == 4;
			string next = extra ? "StEx" : "St1";
			StageDataPackage dest = new StageDataPackage(menuStage.GlobalData);
			dest.Difficulty = CourseDifficulty(NetplayDifficulty);
			dest.MyPlane = CreateSeat(dest, seatCharacters[0], seatShots[0], new System.Drawing.Point(192, 398));
			if (menuStage.Rep != null)
			{
				menuStage.Rep.CreatRpy();
			}
			dest.SetReplayInfo(next);
			menuStage.StateSwitchData = new StateSwitchDataPackage
			{
				NextState = next,
				NeedInit = true,
				SDPswitch = dest
			};
			StageFrame = frame + 1;
		}

		public static void EnterCoopStage(int atFrame)
		{
			frame = atFrame < 0 ? 0 : atFrame;
			if (game != null)
			{
				game.EnterCoopStage();
			}
		}

		public static void ApplyConfirmed(int seat0, int seat1, int seat2)
		{
			if (game == null || game.GlobalData == null || game.GlobalData.KClass == null)
			{
				return;
			}
			WriteKeys(SeatKey(0), seat0);
			WriteKeys(SeatKey(1), seat1);
			WriteKeys(SeatKey(2), seat2);
			int merged = seat0 | seat1 | seat2;
			merged = (merged & ~2) | Rising(2, seat0, seat1, seat2);
			merged = (merged & ~8) | Rising(8, seat0, seat1, seat2);
			if (game.NetplayUsesConfirmEdge())
			{
				merged = (merged & ~1) | Rising(1, seat0, seat1, seat2);
			}
			WriteKeys(game.GlobalData.KClass, merged);
			restartEdge = Rising(2048, seat0, seat1, seat2) != 0;
			previousSeat0 = seat0;
			previousSeat1 = seat1;
			previousSeat2 = seat2;
		}

		public static void ApplyConfirmedTouch(int seat, float dx, float dy, int unlimited)
		{
			if (NetplayPlayers <= 1 || (dx == 0f && dy == 0f))
			{
				return;
			}
			BaseMyPlane plane = activeStage == null ? null : SeatAt(activeStage, seat);
			if (plane == null || !plane.CanAcceptTouchMovement())
			{
				if (seat == netplayLocal)
				{
					StoreTouchResidual(dx, dy);
				}
				return;
			}
			plane.ApplyTouch(dx, dy, unlimited != 0);
		}

		private static int Rising(int bit, int seat0, int seat1, int seat2)
		{
			int edge = 0;
			if ((seat0 & bit) != 0 && (previousSeat0 & bit) == 0)
			{
				edge |= bit;
			}
			if ((seat1 & bit) != 0 && (previousSeat1 & bit) == 0)
			{
				edge |= bit;
			}
			if ((seat2 & bit) != 0 && (previousSeat2 & bit) == 0)
			{
				edge |= bit;
			}
			return edge;
		}

		private static DifficultLevel CourseDifficulty(int index)
		{
			switch (index)
			{
			case 0:
				return DifficultLevel.Easy;
			case 2:
				return DifficultLevel.Hard;
			case 3:
				return DifficultLevel.Lunatic;
			case 4:
				return DifficultLevel.Extra;
			case 5:
				return DifficultLevel.Ultra;
			default:
				return DifficultLevel.Normal;
			}
		}

		public static KeyClass KeysFor(BaseObject obj)
		{
			if (drivingSeat >= 0 && BelongsToDriving(obj))
			{
				return SeatKey(drivingSeat);
			}
			return obj.StageData.KClass;
		}

		public static void ControlPlanes(StageDataPackage stage)
		{
			if (stage == null || stage.MyPlane == null)
			{
				return;
			}
			activeStage = stage;
			if (NetplayPlayers <= 1)
			{
				stage.MyPlane.Ctrl();
				return;
			}
			List<BaseMyPlane> roster = EnsureAllies(stage);
			if (stage.TimeMain == 1)
			{
				ReviveGhosts(stage);
			}
			try
			{
				Drive(0, stage.MyPlane);
				for (int i = 0; i < roster.Count; i++)
				{
					Drive(i + 1, roster[i]);
				}
			}
			finally
			{
				drivingSeat = -1;
				driving = null;
			}
			Gestures(stage);
		}

		public static int DeathbombFrames()
		{
			return NetplayPlayers > 1 ? 40 : 20;
		}

		public static void SetChallenge(bool enabled, bool keepBullets)
		{
			Challenge = enabled;
			ChallengeKeepBullets = enabled && keepBullets;
		}

		public static void CountDeath(BaseMyPlane plane)
		{
			if (!Challenge || plane == null)
			{
				return;
			}
			int count;
			deaths.TryGetValue(plane, out count);
			deaths[plane] = count + 1;
		}

		public static int DeathCount(BaseMyPlane plane)
		{
			int count;
			if (plane == null || !deaths.TryGetValue(plane, out count))
			{
				return 0;
			}
			return count;
		}

		public static bool WillGhost(BaseMyPlane plane)
		{
			return !Challenge && NetplayPlayers > 1 && plane != null && plane.Life <= 0 && !ghosts.Contains(plane);
		}

		public static void EnterGhost(BaseMyPlane plane)
		{
			if (plane == null || !ghosts.Add(plane))
			{
				return;
			}
			plane.HitEnabled = false;
			plane.SpellEnabled = false;
			plane.Time = 0;
			plane.DeadTime = -1;
			ghostAnchor[plane] = plane.OriginalPosition;
			ghostPhase[plane] = 0;
			if (plane.SubPlaneList == null)
			{
				return;
			}
			for (int i = 0; i < plane.SubPlaneList.Count; i++)
			{
				plane.SubPlaneList[i].Enabled = false;
			}
		}

		public static bool CoopWipeReady(StageDataPackage stage)
		{
			if (NetplayPlayers <= 1)
			{
				return true;
			}
			if (stage == null || !AllSeatsGhost(stage))
			{
				wipeFrame = -1;
				return false;
			}
			if (wipeFrame < 0)
			{
				wipeFrame = frame;
			}
			return frame - wipeFrame >= 180;
		}

		public static void NoteRunEnd(string next)
		{
			if (NetplayPlayers <= 1 || stageCleared || next == null)
			{
				return;
			}
			if (next == "All" || next == "FinalReplaySaveMenu" || next == "GameSetMenu" || next == "MainMenu")
			{
				stageCleared = true;
			}
		}

		public static bool MatchSettled()
		{
			return NetplayPlayers > 1 && (stageCleared || (wipeFrame >= 0 && frame - wipeFrame >= 180));
		}

		public static void ReleaseMatch()
		{
			NetplayPlayers = 1;
		}

		public static float BossDamageScale()
		{
			if (NetplayPlayers <= 1 || activeStage == null)
			{
				return 1f;
			}
			int living = 0;
			ForEachSeat(activeStage, (plane) =>
			{
				if (!ghosts.Contains(plane))
				{
					living++;
				}
			});
			if (living >= 3)
			{
				return 2f / 3f;
			}
			if (living == 2)
			{
				return 0.75f;
			}
			return 1f;
		}

		public static BaseMyPlane ItemHome(BaseItem item)
		{
			if (item == null || item.StageData == null)
			{
				return null;
			}
			BaseMyPlane mine = item.StageData.MyPlane;
			if (NetplayPlayers <= 1)
			{
				return mine;
			}
			if (!IsPowerItem(item))
			{
				return IsPickerItem(item) ? NearestOperable(item, false) ?? mine : mine;
			}
			BaseMyPlane current;
			if (powerHomes.TryGetValue(item, out current) && Operable(current) && current.Power < 400)
			{
				return current;
			}
			BaseMyPlane next = NearestOperable(item, true) ?? NearestOperable(item, false) ?? mine;
			if (current != null)
			{
				powerHomes.Remove(item);
			}
			if (next != null)
			{
				powerHomes.Add(item, next);
			}
			return next;
		}

		public static bool PowerTouched(BaseItem item)
		{
			if (NetplayPlayers <= 1 || !IsPowerItem(item) || item.StageData == null)
			{
				return false;
			}
			bool touched = false;
			ForEachSeat(item.StageData, (plane) =>
			{
				if (Operable(plane) && item.HitCheck(plane))
				{
					touched = true;
				}
			});
			return touched;
		}

		public static void ShowAllies(StageDataPackage stage)
		{
			List<BaseMyPlane> roster;
			if (stage == null || !allies.TryGetValue(stage, out roster))
			{
				return;
			}
			for (int i = 0; i < roster.Count; i++)
			{
				roster[i].Show();
			}
		}

		public static void MissTouchingSeat(BaseObject attacker)
		{
			if (attacker == null || attacker.StageData == null)
			{
				return;
			}
			Touch(attacker, attacker.StageData.MyPlane);
			List<BaseMyPlane> roster;
			if (!allies.TryGetValue(attacker.StageData, out roster))
			{
				return;
			}
			for (int i = 0; i < roster.Count; i++)
			{
				Touch(attacker, roster[i]);
			}
		}

		public static bool HitTouhouBullet(BaseBullet_Touhou bullet)
		{
			if (NetplayPlayers <= 1 || bullet == null || bullet.StageData == null)
			{
				return false;
			}
			var planes = new List<BaseMyPlane>();
			if (bullet.StageData.MyPlane != null)
			{
				planes.Add(bullet.StageData.MyPlane);
			}
			List<BaseMyPlane> roster;
			if (allies.TryGetValue(bullet.StageData, out roster))
			{
				planes.AddRange(roster);
			}
			for (int i = 0; i < planes.Count; i++)
			{
				BaseMyPlane plane = planes[i];
				if (!plane.HitEnabled || !bullet.HitCheck(plane))
				{
					continue;
				}
				plane.PreMiss();
				if (!bullet.UnRemoveable)
				{
					bullet.GiveEndEffect();
					bullet.BulletList.Remove(bullet);
				}
				return true;
			}
			if (!bullet.Grazed)
			{
				for (int i = 0; i < planes.Count; i++)
				{
					BaseMyPlane plane = planes[i];
					if (!plane.HitEnabled || !bullet.HitCheck(plane, 24f / bullet.ScaleLength + bullet.Region))
					{
						continue;
					}
					bullet.Grazed = true;
					plane.Graze++;
					if (plane.Graze % 10 == 0)
					{
						plane.HighItemScore += 10;
					}
					bullet.StageData.SoundPlay("se_graze.wav");
					new BaseEffect(bullet.StageData, "GrazeG", plane.Position, 5f, bullet.Ran.NextDouble() * Math.PI * 2.0)
					{
						Scale = 1f,
						TransparentVelocity = -20f,
						ScaleVelocity = -0.05f,
						AngleWithDirection = false
					};
					break;
				}
			}
			return true;
		}

		public static int SeatAxis(int seat, int axis)
		{
			BaseMyPlane plane = SeatPlane(seat);
			if (plane == null)
			{
				return 0;
			}
			float value = axis == 0 ? plane.OriginalPosition.X : plane.OriginalPosition.Y;
			return BitConverter.SingleToInt32Bits(value);
		}

		public static int LogicHash()
		{
			if (game == null || game.GlobalData == null || game.GlobalData.KClass == null)
			{
				return 0;
			}
			var keys = game.GlobalData.KClass;
			int mask = (keys.Key_Z ? 1 : 0) | (keys.Key_X ? 2 : 0) | (keys.Key_Shift ? 4 : 0) | (keys.Key_ESC ? 8 : 0)
				| (keys.ArrowUp ? 16 : 0) | (keys.ArrowDown ? 32 : 0) | (keys.ArrowLeft ? 64 : 0) | (keys.ArrowRight ? 128 : 0)
				| (keys.Key_Ctrl ? 256 : 0) | (keys.Key_C ? 1024 : 0);
			int hash = unchecked(frame * 16777619 ^ mask);
			hash = unchecked(hash * 16777619 ^ game.NetplayStamp());
			hash = unchecked(hash * 16777619 ^ AllyHash());
			hash = unchecked(hash * 16777619 ^ WorldHash());
			if (activeStage != null)
			{
				hash = unchecked(hash * 16777619 ^ PlaneStateHash(activeStage.MyPlane));
			}
			return hash;
		}

		private static int WorldHash()
		{
			if (activeStage == null)
			{
				return 0;
			}
			int hash = activeStage.Ran == null ? 0 : activeStage.Ran.Stream;
			hash = MixPositions(hash, activeStage.BulletList);
			hash = MixPositions(hash, activeStage.MyBulletList);
			hash = MixPositions(hash, activeStage.ItemList);
			hash = MixPositions(hash, activeStage.EnemyPlaneList);
			BaseBossTouhou boss = activeStage.Boss;
			if (boss != null)
			{
				hash = unchecked(hash * 16777619 ^ BitConverter.SingleToInt32Bits(boss.HealthPoint));
				hash = unchecked(hash * 16777619 ^ BitConverter.SingleToInt32Bits(boss.OriginalPosition.X));
				hash = unchecked(hash * 16777619 ^ BitConverter.SingleToInt32Bits(boss.OriginalPosition.Y));
			}
			return hash;
		}

		private static int MixPositions(int hash, System.Collections.IEnumerable list)
		{
			if (list == null)
			{
				return hash;
			}
			int count = 0;
			foreach (BaseObject obj in list)
			{
				count++;
				if (obj == null)
				{
					continue;
				}
				hash = unchecked(hash * 16777619 ^ BitConverter.SingleToInt32Bits(obj.OriginalPosition.X));
				hash = unchecked(hash * 16777619 ^ BitConverter.SingleToInt32Bits(obj.OriginalPosition.Y));
			}
			return unchecked(hash * 16777619 ^ count);
		}

		private static int AllyHash()
		{
			List<BaseMyPlane> roster;
			if (activeStage == null || !allies.TryGetValue(activeStage, out roster))
			{
				return 0;
			}
			int hash = 0;
			for (int i = 0; i < roster.Count; i++)
			{
				hash = unchecked(hash * 16777619 ^ roster[i].OriginalPosition.X.GetHashCode());
				hash = unchecked(hash * 16777619 ^ roster[i].OriginalPosition.Y.GetHashCode());
				hash = unchecked(hash * 16777619 ^ PlaneStateHash(roster[i]));
			}
			return hash;
		}

		private static int PlaneStateHash(BaseMyPlane plane)
		{
			if (plane == null)
			{
				return 0;
			}
			int hash = plane.Life;
			hash = unchecked(hash * 16777619 ^ plane.Power);
			hash = unchecked(hash * 16777619 ^ plane.Spell);
			return unchecked(hash * 16777619 ^ (ghosts.Contains(plane) ? 1 : 0));
		}

		private static void Drive(int seat, BaseMyPlane plane)
		{
			drivingSeat = seat;
			driving = plane;
			if (plane == null)
			{
				return;
			}
			if (ghosts.Contains(plane))
			{
				if (plane.Life >= 0)
				{
					LeaveGhost(plane);
				}
				else
				{
					FloatGhost(plane);
					return;
				}
			}
			plane.Ctrl();
		}

		private static void LeaveGhost(BaseMyPlane plane)
		{
			ghosts.Remove(plane);
			ghostAnchor.Remove(plane);
			ghostPhase.Remove(plane);
			plane.HitEnabled = true;
			plane.SpellEnabled = true;
		}

		private static void FloatGhost(BaseMyPlane plane)
		{
			int phase;
			if (!ghostPhase.TryGetValue(plane, out phase))
			{
				phase = 0;
			}
			phase++;
			ghostPhase[plane] = phase;
			PointF anchor;
			if (!ghostAnchor.TryGetValue(plane, out anchor))
			{
				anchor = plane.OriginalPosition;
				ghostAnchor[plane] = anchor;
			}
			plane.OriginalPosition = new PointF(anchor.X + (float)Math.Sin(phase * 0.09) * 8f, anchor.Y + (float)Math.Sin(phase * 0.13) * 6f);
			plane.Time = plane.UnmatchedTime;
			plane.HitEnabled = false;
		}

		private static void ReviveGhosts(StageDataPackage stage)
		{
			ForEachSeat(stage, (plane) =>
			{
				if (!ghosts.Contains(plane))
				{
					return;
				}
				LeaveGhost(plane);
				if (plane.Life < 0)
				{
					plane.Life = 0;
				}
				plane.Time = plane.UnmatchedTime - 120;
				plane.DeadTime = -1;
			});
			wipeFrame = -1;
		}

		private static void Rescue(BaseMyPlane plane)
		{
			LeaveGhost(plane);
			plane.Life = 0;
			plane.Power = 250;
			plane.Spell = 2;
			plane.Time = plane.UnmatchedTime - 230;
			plane.DeadTime = -1;
			wipeFrame = -1;
		}

		private static void Gestures(StageDataPackage stage)
		{
			int count = SeatCount(stage);
			var planes = new BaseMyPlane[count];
			for (int i = 0; i < count; i++)
			{
				planes[i] = SeatPlane(i);
			}
			for (int giver = 0; giver < count; giver++)
			{
				BaseMyPlane plane = planes[giver];
				KeyClass keys = SeatKey(giver);
				bool shift = keys.Key_Shift;
				bool shot = keys.Key_Z;
				bool shiftEdge = shift && !shiftHeld[giver];
				bool shotEdge = shot && !shotHeld[giver];
				shiftHeld[giver] = shift;
				shotHeld[giver] = shot;
				if (plane == null || ghosts.Contains(plane))
				{
					lifeTaps[giver] = 0;
					powerTaps[giver] = 0;
					continue;
				}
				int lifeTarget = -1;
				if (shot || plane.Life < 1)
				{
					lifeTaps[giver] = 0;
				}
				else if (shiftEdge)
				{
					lifeTarget = LifeTarget(planes, giver);
					if (lifeTarget < 0 || frame - lifeTapFrame[giver] > 24)
					{
						lifeTaps[giver] = 0;
					}
					if (lifeTarget >= 0)
					{
						lifeTaps[giver]++;
						lifeTapFrame[giver] = frame;
						if (lifeTaps[giver] >= 5)
						{
							GiveLife(plane, planes[lifeTarget]);
							lifeTaps[giver] = 0;
						}
					}
				}
				else if (lifeTaps[giver] > 0 && (frame - lifeTapFrame[giver] > 24 || LifeTarget(planes, giver) < 0))
				{
					lifeTaps[giver] = 0;
				}
				if (plane.Power < 200)
				{
					powerTaps[giver] = 0;
				}
				else if (shotEdge)
				{
					int powerTarget = PowerTarget(planes, giver);
					if (powerTarget < 0 || frame - powerTapFrame[giver] > 24)
					{
						powerTaps[giver] = 0;
					}
					if (powerTarget >= 0)
					{
						powerTaps[giver]++;
						powerTapFrame[giver] = frame;
						if (powerTaps[giver] >= 5)
						{
							plane.Power -= 100;
							planes[powerTarget].Power += 100;
							powerTaps[giver] = 0;
						}
					}
				}
				else if (powerTaps[giver] > 0 && (frame - powerTapFrame[giver] > 24 || PowerTarget(planes, giver) < 0))
				{
					powerTaps[giver] = 0;
				}
			}
		}

		private static void GiveLife(BaseMyPlane giver, BaseMyPlane receiver)
		{
			if (giver == null || receiver == null || giver.Life < 1)
			{
				return;
			}
			giver.Life--;
			if (ghosts.Contains(receiver))
			{
				Rescue(receiver);
			}
			else
			{
				receiver.Life++;
			}
		}

		private static int LifeTarget(BaseMyPlane[] planes, int giver)
		{
			int best = -1;
			for (int i = 0; i < planes.Length; i++)
			{
				if (i == giver || planes[i] == null || !Near(planes[giver], planes[i]))
				{
					continue;
				}
				if (best < 0 || PreferLife(planes[i], i, planes[best], best))
				{
					best = i;
				}
			}
			return best;
		}

		private static bool PreferLife(BaseMyPlane candidate, int candidateSeat, BaseMyPlane current, int currentSeat)
		{
			bool candidateGhost = ghosts.Contains(candidate);
			bool currentGhost = ghosts.Contains(current);
			if (candidateGhost != currentGhost)
			{
				return candidateGhost;
			}
			if (candidate.Life != current.Life)
			{
				return candidate.Life < current.Life;
			}
			return candidateSeat < currentSeat;
		}

		private static int PowerTarget(BaseMyPlane[] planes, int giver)
		{
			int best = -1;
			for (int i = 0; i < planes.Length; i++)
			{
				if (i == giver || !Operable(planes[i]) || planes[i].Power >= 400 || !Near(planes[giver], planes[i]))
				{
					continue;
				}
				if (best < 0 || planes[i].Power < planes[best].Power || (planes[i].Power == planes[best].Power && i < best))
				{
					best = i;
				}
			}
			return best;
		}

		private static bool Near(BaseMyPlane a, BaseMyPlane b)
		{
			float dx = a.OriginalPosition.X - b.OriginalPosition.X;
			float dy = a.OriginalPosition.Y - b.OriginalPosition.Y;
			return dx * dx + dy * dy <= 400f;
		}

		private static bool Operable(BaseMyPlane plane)
		{
			return plane != null && !ghosts.Contains(plane);
		}

		private static bool IsPowerItem(BaseItem item)
		{
			return item is PowerItem_Touhou || item is PowerItemBig_Touhou;
		}

		private static bool IsPickerItem(BaseItem item)
		{
			return item is ScoreItem_Touhou || item is ScoreItem_Touhou2 || item is ShootingStarShard || item is StarItem_Touhou;
		}

		private static BaseMyPlane NearestOperable(BaseItem item, bool needRoom)
		{
			BaseMyPlane best = null;
			int bestSeat = 0;
			float bestDistance = 0f;
			int seat = 0;
			ForEachSeat(item.StageData, (plane) =>
			{
				int index = seat++;
				if (!Operable(plane) || (needRoom && plane.Power >= 400))
				{
					return;
				}
				float dx = plane.OriginalPosition.X - item.OriginalPosition.X;
				float dy = plane.OriginalPosition.Y - item.OriginalPosition.Y;
				float distance = dx * dx + dy * dy;
				if (best == null || distance < bestDistance || (distance == bestDistance && index < bestSeat))
				{
					best = plane;
					bestSeat = index;
					bestDistance = distance;
				}
			});
			return best;
		}

		private static bool AllSeatsGhost(StageDataPackage stage)
		{
			int count = 0;
			bool all = true;
			ForEachSeat(stage, (plane) =>
			{
				count++;
				if (!ghosts.Contains(plane))
				{
					all = false;
				}
			});
			return count > 1 && all;
		}

		private static int SeatCount(StageDataPackage stage)
		{
			int count = 0;
			ForEachSeat(stage, (plane) => count++);
			return count;
		}

		private static void ForEachSeat(StageDataPackage stage, Action<BaseMyPlane> visit)
		{
			if (stage == null || stage.MyPlane == null || visit == null)
			{
				return;
			}
			visit(stage.MyPlane);
			List<BaseMyPlane> roster;
			if (!allies.TryGetValue(stage, out roster))
			{
				return;
			}
			for (int i = 0; i < roster.Count; i++)
			{
				visit(roster[i]);
			}
		}

		private static bool BelongsToDriving(BaseObject obj)
		{
			if (obj == null || driving == null)
			{
				return false;
			}
			if (object.ReferenceEquals(obj, driving))
			{
				return true;
			}
			List<BaseSubPlane> subs = driving.SubPlaneList;
			if (subs == null)
			{
				return false;
			}
			for (int i = 0; i < subs.Count; i++)
			{
				if (object.ReferenceEquals(subs[i], obj))
				{
					return true;
				}
			}
			return false;
		}

		private static void Touch(BaseObject attacker, BaseMyPlane plane)
		{
			if (plane != null && plane.HitEnabled && attacker.HitCheck(plane))
			{
				plane.PreMiss();
			}
		}

		private static List<BaseMyPlane> EnsureAllies(StageDataPackage stage)
		{
			List<BaseMyPlane> roster;
			if (allies.TryGetValue(stage, out roster))
			{
				return roster;
			}
			roster = new List<BaseMyPlane>();
			System.Drawing.Point[] spots = { new System.Drawing.Point(112, 398), new System.Drawing.Point(272, 398) };
			for (int seat = 1; seat < NetplayPlayers && seat < spots.Length + 1; seat++)
			{
				roster.Add(CreateSeat(stage, seatCharacters[seat], seatShots[seat], spots[seat - 1]));
			}
			allies.Add(stage, roster);
			return roster;
		}

		private static BaseMyPlane CreateSeat(StageDataPackage stage, int character, int shot, System.Drawing.Point where)
		{
			switch (character)
			{
			case 1:
				return new MyPlane_Marisa(stage, where);
			case 2:
				return new MyPlane_Sanae(stage, where);
			case 3:
				return new MyPlane_Koishi(stage, where);
			case 4:
				return shot == 1 ? (BaseMyPlane)new MyPlane_AyaB(stage, where) : new MyPlane_Aya(stage, where);
			default:
				return new MyPlane_Reimu(stage, where);
			}
		}

		private static BaseMyPlane SeatPlane(int seat)
		{
			if (activeStage == null)
			{
				return null;
			}
			if (seat <= 0)
			{
				return activeStage.MyPlane;
			}
			List<BaseMyPlane> roster;
			if (!allies.TryGetValue(activeStage, out roster) || seat - 1 >= roster.Count)
			{
				return null;
			}
			return roster[seat - 1];
		}

		private static KeyClass SeatKey(int seat)
		{
			if (seatKeys[seat] == null)
			{
				seatKeys[seat] = new KeyClass();
			}
			return seatKeys[seat];
		}

		private static void WriteKeys(KeyClass keys, int buttons)
		{
			keys.Key_Z = (buttons & 1) != 0;
			keys.Key_X = (buttons & 2) != 0;
			keys.Key_Shift = (buttons & 4) != 0;
			keys.Key_ESC = (buttons & 8) != 0;
			keys.ArrowUp = (buttons & 16) != 0;
			keys.ArrowDown = (buttons & 32) != 0;
			keys.ArrowLeft = (buttons & 64) != 0;
			keys.ArrowRight = (buttons & 128) != 0;
			keys.Key_Ctrl = (buttons & 256) != 0;
			keys.Key_C = (buttons & 1024) != 0;
		}

		public static async System.Threading.Tasks.Task Start()
		{
			GlHost.Api = new JsGlApi();
			AudioHost.Api = new JsAudioApi();
			System.Drawing.GlyphRaster.Draw = delegate(string text, int width, int height, float sizePx, bool bold, bool italic, int argb, string family)
			{
				return ThsssJs.RasterTextBox(text, width, height, sizePx, bold, italic, argb, family ?? "sans-serif");
			};
			await ContentLoader.LoadAsync();
			ThsssJs.SetStatus("Creating the Direct3D device…");
			game = new Game_Main();
			if (!game.initSuccess)
			{
				throw new InvalidOperationException("Game_Main did not finish device init.");
			}
			FlushSaves();
			try
			{
				unlockFps = new INI_RW(".\\Setting.INI").IniReadValue("Mode", "UnlockFPS") != "0";
			}
			catch (Exception)
			{
				unlockFps = true;
			}
			Game_Main.RefreshUnlocked = unlockFps;
			ThsssJs.SetStatus("Device ready. Click the canvas. Arrows move, Z shoots, X bombs, Shift slows, Esc pauses.");
		}

		public static void MarkExited()
		{
			exited = true;
		}

		public static void NotifyClosed()
		{
			exited = true;
			if (exitNotified)
			{
				return;
			}
			exitNotified = true;
			try
			{
				ThsssJs.NotifyExit();
			}
			catch (Exception)
			{
			}
		}

		public static int FpsUnlocked()
		{
			return unlockFps ? 1 : 0;
		}

		public static void SetFpsUnlocked(int value)
		{
			unlockFps = value != 0;
			Game_Main.RefreshUnlocked = unlockFps;
			try
			{
				new INI_RW(".\\Setting.INI").IniWriteValue("Mode", "UnlockFPS", unlockFps ? "1" : "0");
			}
			catch (Exception)
			{
			}
		}

		public static void Frame()
		{
			if (exited || game == null || !game.initSuccess)
			{
				return;
			}
			ContentLoader.Pump(2);
			try
			{
				game.MainProcess();
			}
			catch (Exception ex)
			{
				ThsssJs.SetStatus(ex.ToString());
				Console.WriteLine(ex);
				game = null;
				return;
			}
			frame++;
			if (frame % 30 == 0)
			{
				FlushSaves();
			}
		}

		public static void Simulate()
		{
			if (exited || game == null || !game.initSuccess)
			{
				return;
			}
			ContentLoader.Pump(2);
			try
			{
				game.SimulateOnly();
			}
			catch (Exception ex)
			{
				ThsssJs.SetStatus(ex.ToString());
				Console.WriteLine(ex);
				game = null;
				return;
			}
			frame++;
			if (frame % 30 == 0)
			{
				FlushSaves();
			}
		}

		public static void Draw(float alpha)
		{
			if (exited || game == null || !game.initSuccess)
			{
				return;
			}
			try
			{
				game.DrawOnly(alpha);
			}
			catch (Exception ex)
			{
				ThsssJs.SetStatus(ex.ToString());
				Console.WriteLine(ex);
				game = null;
			}
		}

		public static int TouchSurface()
		{
			if (game == null)
			{
				return 0;
			}
			return game.TouchSurface();
		}

		private static float touchResidualX;

		private static float touchResidualY;

		public static bool TouchInputEnabled { get; private set; }

		public static void SetTouchInputEnabled(bool enabled)
		{
			TouchInputEnabled = enabled;
		}

		public static void StoreTouchResidual(float x, float y)
		{
			if (NetplayPlayers > 1 && drivingSeat >= 0 && drivingSeat != netplayLocal)
			{
				return;
			}
			touchResidualX = x;
			touchResidualY = y;
		}

		public static float TakeTouchResidualX()
		{
			return touchResidualX;
		}

		public static float TakeTouchResidualY()
		{
			var y = touchResidualY;
			touchResidualX = 0f;
			touchResidualY = 0f;
			return y;
		}

		public static int TouchShift(float dx, float dy, int unlimited)
		{
			if (!TouchInputEnabled || game == null || game.WorkspaceActive)
			{
				return 0;
			}
			return game.TouchShift(dx, dy, unlimited);
		}

		public static int ReplayMenuReady()
		{
			return game != null && game.WorkspaceMenuReady() ? 1 : 0;
		}

		public static string InspectReplay(string path)
		{
			return Game_Main.DescribeReplay(path);
		}

		public static int OpenReplay(string path, int stage)
		{
			if (game == null)
			{
				return 0;
			}
			KeyboardStateMap.Down.Clear();
			// The retail parses stage and script data before its x87 precision control
			// drops to single, so the load itself stays at full double precision.
			Thsss.Numerics.X87Math.Round24Enabled = false;
			try
			{
				return game.OpenWorkspaceReplay(path, stage) ? 1 : 0;
			}
			finally
			{
				Thsss.Numerics.X87Math.Round24Enabled = true;
			}
		}

		public static int ReplayStep(int render)
		{
			if (game == null || !game.WorkspaceActive)
			{
				return 0;
			}
			if (!game.WorkspaceEnded)
			{
				KeyboardStateMap.Down.Clear();
				game.SimulateOnly();
			}
			if (render != 0)
			{
				game.DrawOnly(1f);
			}
			return 1;
		}

		public static string ReplayState()
		{
			return game == null ? "{\"frame\":0,\"total\":0,\"ended\":false,\"stage\":0,\"startStage\":0}" : game.WorkspaceStateJson();
		}

		public static void WorkspaceAudio(int hold)
		{
			if (game != null)
			{
				game.WorkspaceAudio(hold != 0);
			}
		}

		public static void WriteUserFile(string path, string base64)
		{
			var relative = UserPath(path);
			if (relative.Length == 0)
			{
				return;
			}
			var bytes = Convert.FromBase64String(base64 ?? "");
			var native = relative.Replace('/', Path.DirectorySeparatorChar);
			var dir = Path.GetDirectoryName(native);
			if (!string.IsNullOrEmpty(dir))
			{
				Directory.CreateDirectory(dir);
			}
			File.WriteAllBytes(native, bytes);
			Remember(native);
		}

		public static void RemoveUserFile(string path)
		{
			var relative = UserPath(path);
			if (relative.Length == 0)
			{
				return;
			}
			var native = relative.Replace('/', Path.DirectorySeparatorChar);
			if (File.Exists(native))
			{
				File.Delete(native);
			}
			hashes.Remove(native);
			hashes.Remove(relative);
		}

		private static string UserPath(string path)
		{
			var text = (path ?? "").Replace('\\', '/').TrimStart('/');
			if (text.Length == 0 || text.Contains("..") || text.IndexOf('/') != text.LastIndexOf('/'))
			{
				return "";
			}
			return text;
		}

		public static void OnKey(string name, int down)
		{
			if (game == null || game.Form_Main == null || string.IsNullOrEmpty(name) || game.WorkspaceActive)
			{
				return;
			}
			var pressed = down != 0;
			if (pressed)
			{
				game.Form_Main.RaiseKeyDown(Keys.Parse(name));
			}
			else
			{
				game.Form_Main.RaiseKeyUp(Keys.Parse(name));
			}
			Key key;
			if (TryMap(name, out key))
			{
				if (pressed)
				{
					KeyboardStateMap.Down.Add(key);
				}
				else
				{
					KeyboardStateMap.Down.Remove(key);
				}
			}
		}

		private static bool TryMap(string name, out Key key)
		{
			switch (name)
			{
			case "Left": key = Key.LeftArrow; return true;
			case "Right": key = Key.RightArrow; return true;
			case "Up": key = Key.UpArrow; return true;
			case "Down": key = Key.DownArrow; return true;
			case "ShiftKey": key = Key.LeftShift; return true;
			case "ControlKey": key = Key.LeftControl; return true;
			case "Menu": key = Key.LeftAlt; return true;
			case "Return": key = Key.Return; return true;
			case "Escape": key = Key.Escape; return true;
			case "Space": key = Key.Space; return true;
			case "Z": key = Key.Z; return true;
			case "X": key = Key.X; return true;
			case "P": key = Key.P; return true;
			case "R": key = Key.R; return true;
			case "OemMinus": key = Key.Minus; return true;
			case "Oemplus": key = Key.Equals; return true;
			case "F8": key = Key.F8; return true;
			default:
				key = Key.Escape;
				return false;
			}
		}

		private static void FlushSaves()
		{
			Remember("Setting.INI");
			Remember("Score.dat");
			Remember("Log.txt");
			if (Directory.Exists("Replay"))
			{
				foreach (var file in Directory.GetFiles("Replay"))
				{
					Remember(file);
				}
			}
		}

		private static void Remember(string path)
		{
			if (!File.Exists(path))
			{
				return;
			}
			var bytes = File.ReadAllBytes(path);
			string hash;
			using (var sha = SHA256.Create())
			{
				hash = Convert.ToBase64String(sha.ComputeHash(bytes));
			}
			string previous;
			if (hashes.TryGetValue(path, out previous) && previous == hash)
			{
				return;
			}
			hashes[path] = hash;
			ThsssJs.WriteSave(path.Replace('\\', '/'), Convert.ToBase64String(bytes));
		}
	}
}
