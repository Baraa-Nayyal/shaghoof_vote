"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { login, logout, getProfile, getSettings, publishPost, castVote as saveVote, updateUser, setVoting, deletePost } from "../lib/backend";
import { ArrowLeft, Check, ChevronDown, ExternalLink, Flame, Heart, LogIn, Trash2, Trophy, Upload, Users, X } from "lucide-react";
import LinkedInPostCard from "../components/posts/LinkedInPostCard";
import LinkedInPostForm from "../components/posts/LinkedInPostForm";
import { getLinkedInEmbedUrl, normalizeLinkedInUrl, type PostSubmission } from "../components/posts/linkedin-post";

type Nominee = {
  id: number; name: string; handle: string; title: string; description: string;
  category: string | string[]; url: string; visual: string; initials: string;
  avatarData?: string; postText?: string; imageData?: string;
};
type Role = "voter" | "publisher" | "super_admin";
type RegisteredMember = { id: string; name: string; handle: string; email: string; role: Role; blocked: boolean };
type PostRow = Omit<Nominee, "avatarData" | "imageData" | "postText"> & {
  avatarData: string | null; imageData: string | null; postText: string | null;
};
type VoteCount = { post_id: number; category: string; vote_count: number | string };
type VoteRow = { voter_name: string; post_id: number; category: string; created_at: string };
type AuditRow = { id: number; action: string; target: string | null; created_at: string };

// The API may limit results per response. Read in stable, ordered batches.
async function readPages<T>(
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const result: T[] = [];
  const pageSize = 100;
  let from = 0;
  while (true) {
    const { data, error } = await read(from, from + pageSize - 1);
    if (error) throw error;
    if (!data?.length) return result;
    result.push(...data);
    from += data.length;
  }
}

function errorMessage(error: unknown): string {
  const message = typeof error === "object" && error && "message" in error
    ? String(error.message) : String(error ?? "");
  if (/Already voted|duplicate key/i.test(message)) return "هذا الاسم صوّت مسبقاً ضمن هذه الفئة.";
  if (/Voting closed/i.test(message)) return "التصويت مغلق حالياً.";
  if (/Invalid name/i.test(message)) return "يرجى كتابة اسم صالح.";
  if (/Invalid candidate|Post not found/i.test(message)) return "هذا المنشور لم يعد متاحاً.";
  if (/Invalid login credentials/i.test(message)) return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
  if (/signup(s)? (is |are )?disabled|sign up.*not allowed/i.test(message)) return "التسجيل غير متاح حالياً. تواصل مع الإدارة.";
  if (/rate limit|too many requests|security purposes/i.test(message)) return "محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.";
  if (/error sending.*email|email address not authorized|email.*not authorized/i.test(message)) return "تعذر إنشاء الحساب. تواصل مع الإدارة للتحقق من إعدادات التسجيل."; 
  if (/password.*(weak|length|characters|least)/i.test(message)) return "كلمة المرور لا تحقق شروط الأمان المطلوبة.";
  if (/Email not confirmed|Verified email required/i.test(message)) return "الحساب غير مفعّل بعد. تواصل مع الإدارة.";
  if (/User already registered/i.test(message)) return "يوجد حساب بهذا البريد. سجّل الدخول أو تواصل مع الإدارة."; 
  if (/Not authorized|permission denied|row-level security|protected/i.test(message)) return "لا تملك الصلاحية اللازمة لتنفيذ هذه العملية.";
  return "تعذر تنفيذ العملية. تحقق من الاتصال وحاول مجدداً.";
}

const categories = [
  { id: "post", name: "أفضل منشور", en: "BEST POST", description: "منشور متكامل جمع بين الفكرة والمحتوى وطريقة التقديم.", color: "blue", icon: "✦" },
  { id: "visual", name: "أفضل تصميم", en: "BEST VISUAL", description: "أفضل توظيف للصورة والتصميم لخدمة الفكرة.", color: "pink", icon: "◈" },
  { id: "hook", name: "أفضل Hook", en: "BEST HOOK", description: "افتتاحية خطفت الانتباه من أول سطر.", color: "yellow", icon: "↗" },
  { id: "story", name: "أفضل قصة", en: "BEST STORYTELLING", description: "قصة أو تجربة وصلت فكرتها بطريقة مؤثرة.", color: "mint", icon: "❝" },
  { id: "idea", name: "الفكرة الأكثر إبداعاً", en: "MOST CREATIVE IDEA", description: "زاوية مختلفة وفكرة تستحق التوقف عندها.", color: "sky", icon: "✳" },
  { id: "value", name: "الأكثر قيمة وفائدة", en: "MOST VALUABLE", description: "محتوى يترك لدى القارئ معرفة قابلة للاستخدام.", color: "navy", icon: "⌘" },
  { id: "impact", name: "صانع الأثر", en: "IMPACT MAKER", description: "منشور فتح نقاشاً أو ترك أثراً واضحاً.", color: "blue", icon: "♡" },
];

const slides = [
  { eyebrow: "SHAGHOOF COMMUNITY AWARDS", title: "صوّتوا لشغفنا", text: "12 يوماً من النشر، التعلّم والاستمرارية... وهلأ دوركم تختاروا الأفضل.", accent: "شغفنا" },
  { eyebrow: "12 DAYS · ONE COMMUNITY", title: "12 يوم من المنشورات على LinkedIn", text: "طلاب شغوف قرروا يلتزموا بالنشر اليومي، ويشاركوا أفكارهم وتجاربهم مع العالم.", accent: "12 يوم" },
  { eyebrow: "MORE THAN POSTS", title: "مو بس نشرنا... شجعنا بعضنا لنستمر", text: "كل منشور كان خطوة، وكل تفاعل كان دفعة جديدة. هاي التجربة احتفلنا فيها سوا.", accent: "نستمر" },
  { eyebrow: "NOW IT'S YOUR TURN", title: "وهلأ دوركم تختاروا الأفضل!", text: "تصفّحوا الفئات، اكتشفوا المشاركات، وصوّتوا للمنشور اللي ترك عندكم أثر.", accent: "الأفضل" },
];

const streakParticipants = [
  { name: "Boushra Bassel", url: "https://www.linkedin.com/in/boushra-bassal-a0979a401/" },
  { name: "Waed Hamdo Sheikh", url: "https://www.linkedin.com/in/waed-hamdo-sheikh-65093b35b/" },
  { name: "Joud Ajam", url: "https://www.linkedin.com/in/joud-ajam-b86559457/" },
  { name: "Sinar Badrah", url: "https://www.linkedin.com/in/sinar-badrah-051658455/" },
  { name: "Hiba Khadijah", url: "https://www.linkedin.com/in/hiba-khadijah-b18214456/" },
  { name: "Abd Ulmalik", url: "https://www.linkedin.com/in/abd-ulmalik-127207389/" },
  { name: "Lana Sayes", url: "https://www.linkedin.com/in/lana-sayes-18a9bb447/" },
  { name: "Rama Halou", url: "https://www.linkedin.com/in/rama-halou-23a710457/" },
  { name: "أحمد لبابيدي", url: "https://www.linkedin.com/in/احمد-لبابيدي-a046b23b4/" },
  { name: "Fahdah Shammaa", url: "https://www.linkedin.com/in/fahdah-shammaa/" },
  { name: "Bayan Muaddel", url: "https://www.linkedin.com/in/bayan-muaddel/" },
  { name: "Sana Abras", url: "https://www.linkedin.com/in/sana-abras-894b7140a/" },
];

const streakDates = [
  { day: 20, date: "2026-12-20" },
  { day: 21, date: "2026-12-21" },
  { day: 22, date: "2026-12-22" },
  { day: 23, date: "2026-12-23" },
  { day: 24, date: "2026-12-24" },
  { day: 25, date: "2026-12-25" },
  { day: 26, date: "2026-12-26" },
  { day: 27, date: "2026-12-27" },
  { day: 28, date: "2026-12-28" },
  { day: 29, date: "2026-12-29" },
  { day: 30, date: "2026-12-30" },
  { day: 31, date: "2026-12-31" },
];

export default function Home() {
  const [slide, setSlide] = useState(0);
  const [activeCategory, setActiveCategory] = useState("post");
  const [counts, setCounts] = useState<VoteCount[]>([]);
  const [confirm, setConfirm] = useState<{ nominee: Nominee; category: string } | null>(null);
  const [voterName, setVoterName] = useState("");
  const [lastVoteCategory, setLastVoteCategory] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [showIntro, setShowIntro] = useState(true);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [registeredMembers, setRegisteredMembers] = useState<RegisteredMember[]>([]);
  const [submittedPosts, setSubmittedPosts] = useState<Nominee[]>([]);
  const [activeMember, setActiveMember] = useState<RegisteredMember | null>(null);
  const [sessionUserId, setSessionUserId] = useState<string | null | undefined>(undefined);
  const [showLogin, setShowLogin] = useState(false);
  const [showSubmit, setShowSubmit] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [loginValue, setLoginValue] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [signupName, setSignupName] = useState("");
  const [signupHandle, setSignupHandle] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [signupInfo, setSignupInfo] = useState("");
  const [votingEnabled, setVotingEnabled] = useState(false);
  const [publicLoading, setPublicLoading] = useState(true);
  const [publicError, setPublicError] = useState("");
  const [busy, setBusy] = useState(false);
  const actionLock = useRef(false);
  const publicVersion = useRef(0);
  const [adminRevision, setAdminRevision] = useState(0);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState("");
  const [allVotes, setAllVotes] = useState<VoteRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [votePage, setVotePage] = useState(0);
  const currentMember = activeMember?.id === sessionUserId ? activeMember : null;
  const isAdmin = currentMember?.role === "super_admin" && !currentMember.blocked;
  const canPublish = Boolean(currentMember && !currentMember.blocked &&
    (currentMember.role === "publisher" || currentMember.role === "super_admin"));
  const active = categories.find((item) => item.id === activeCategory)!;
  const visibleNominees = useMemo(() => submittedPosts.filter((item) =>
    Array.isArray(item.category) ? item.category.includes(activeCategory) : item.category === activeCategory
  ), [activeCategory, submittedPosts]);
  const totalVotes = counts.reduce((sum, row) => sum + Number(row.vote_count), 0);
  const categoryName = (id: string) => categories.find((item) => item.id === id)?.name || id;
  const voteCountsByPost = useMemo(() => {
    const result: Record<string, number> = {};
    for (const row of counts) result[`${row.post_id}:${row.category}`] = Number(row.vote_count);
    return result;
  }, [counts]);

  const refreshPublic = useCallback(async () => {
    const version = ++publicVersion.current;
    try {
      const [settings, posts, results] = await Promise.all([
        getSettings(),
        readPages<PostRow>((from, to) => supabase.from("posts").select("*")
          .order("id", { ascending: false }).range(from, to)),
        readPages<VoteCount>((from, to) => supabase.rpc("get_vote_counts")
          .order("post_id").order("category").range(from, to)),
      ]);
      if (version !== publicVersion.current) return false;
      setVotingEnabled(settings?.voting_open === true);
      setSubmittedPosts(posts.map((post) => ({
        ...post, avatarData: post.avatarData ?? undefined,
        imageData: post.imageData ?? undefined, postText: post.postText ?? undefined,
      })));
      setCounts(results);
      setPublicError("");
      return true;
    } catch (error) {
      if (version === publicVersion.current) {
        setVotingEnabled(false);
        setPublicError(errorMessage(error));
      }
      return false;
    } finally {
      if (version === publicVersion.current) setPublicLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshPublic();
    const onFocus = () => { if (!actionLock.current) void refreshPublic(); };
    window.addEventListener("focus", onFocus);
    return () => {
      ++publicVersion.current;
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshPublic]);

  // Supabase owns the session. Never infer authorization from a local email.
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionUserId(session?.user.id ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setActiveMember(null);
    setShowAdmin(false);
    setShowSubmit(false);
    setRegisteredMembers([]);
    setAllVotes([]);
    setAuditLogs([]);
    if (sessionUserId) {
      getProfile().then((profile) => {
        if (cancelled) return;
        if (!profile || profile.id !== sessionUserId) {
          setNotice("تعذر تحميل بيانات الحساب. سجّل الخروج وحاول مجدداً.");
          return;
        }
        setActiveMember(profile as RegisteredMember);
        if (profile.blocked) setNotice("هذا الحساب محظور من النشر والإدارة.");
        else if (profile.role === "voter") setNotice("حسابك بانتظار موافقة الإدارة على النشر.");
      }).catch((error: unknown) => {
        if (!cancelled) setNotice(errorMessage(error));
      });
    }
    return () => { cancelled = true; };
  }, [sessionUserId]);

  useEffect(() => {
    if (!showAdmin || !isAdmin) return;
    let cancelled = false;
    setAdminLoading(true);
    setAdminError("");
    setVotePage(0);
    Promise.all([
      readPages<RegisteredMember>((from, to) => supabase.from("profiles").select("*")
        .order("id").range(from, to)),
      readPages<VoteRow>((from, to) => supabase.from("votes").select("voter_name,post_id,category,created_at")
        .order("created_at", { ascending: false }).order("voter_key").order("category").range(from, to)),
      supabase.from("audit_logs").select("id,action,target,created_at")
        .order("id", { ascending: false }).limit(50).then(({ data, error }) => {
          if (error) throw error;
          return (data || []) as AuditRow[];
        }),
    ]).then(([members, votes, logs]) => {
      if (cancelled) return;
      setRegisteredMembers(members);
      setAllVotes(votes);
      setAuditLogs(logs);
    }).catch((error: unknown) => {
      if (cancelled) return;
      setRegisteredMembers([]);
      setAllVotes([]);
      setAuditLogs([]);
      setAdminError(errorMessage(error));
    }).finally(() => {
      if (!cancelled) setAdminLoading(false);
    });
    return () => { cancelled = true; };
  }, [showAdmin, isAdmin, adminRevision]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  async function runAction(action: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  async function refreshAfter(message: string) {
    const refreshed = await refreshPublic();
    setAdminRevision((value) => value + 1);
    setNotice(refreshed ? message : `${message} تعذر تحديث العرض، أعد تحميل الصفحة.`);
  }

  function switchAuthMode(mode: "login" | "signup") {
    if (busy) return;
    setAuthMode(mode);
    setPassword("");
    setConfirmPassword("");
    setSignupInfo("");
    setNotice("");
  }

  function closeAuth() {
    if (busy) return;
    setShowLogin(false);
    setPassword("");
    setConfirmPassword("");
    setSignupInfo("");
  }

  function signupPublisher(event: React.FormEvent) {
    event.preventDefault();
    const name = signupName.trim();
    const handle = signupHandle.trim()
      .replace(/^https?:\/\/(www\.)?linkedin\.com\/in\//i, "")
      .replace(/^@/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
    const email = loginValue.trim().toLowerCase();
    if (!name || name.length > 100 || !handle || handle.length > 100 || /[\s/<>]/.test(handle)) {
      setNotice("أدخل اسمك وحساب LinkedIn بشكل صحيح.");
      return;
    }
    if (password.length < 8) {
      setNotice("استخدم كلمة مرور لا تقل عن 8 أحرف.");
      return;
    }
    if (password !== confirmPassword) {
      setNotice("كلمتا المرور غير متطابقتين.");
      return;
    }
    void runAction(async () => {
      // The database trigger controls the role. Never send publisher/admin as metadata.
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { name, handle },
        },
      });
      if (error) throw error;
      setPassword("");
      setConfirmPassword("");
      setSignupName("");
      setSignupHandle("");
      setAuthMode("login");
      if (data.session) {
        setShowLogin(false);
        setNotice("تم إنشاء الحساب. النشر متاح بعد موافقة الإدارة.");
      } else {
        // With confirmation disabled a successful new signup normally has a session.
        setSignupInfo("حاول تسجيل الدخول. إذا تعذر الدخول، تواصل مع الإدارة للتحقق من إعدادات التسجيل.");
      }
    });
  }

  function refreshPublisherStatus() {
    if (!sessionUserId) return;
    const expectedId = sessionUserId;
    void runAction(async () => {
      const profile = await getProfile();
      if (!profile || profile.id !== expectedId) {
        setActiveMember(null);
        setNotice("تعذر تحميل حالة الحساب. سجّل الدخول مجدداً.");
        return;
      }
      setActiveMember(profile as RegisteredMember);
      if (profile.blocked) setNotice("الحساب محظور من النشر.");
      else if (profile.role === "publisher" || profile.role === "super_admin") setNotice("تم تفعيل صلاحية النشر.");
      else setNotice("طلب النشر ما زال بانتظار موافقة الإدارة.");
    });
  }

  function loginMember(event: React.FormEvent) {
    event.preventDefault();
    void runAction(async () => {
      await login(loginValue.trim(), password);
      setPassword("");
      setLoginValue("");
      setConfirmPassword("");
      setSignupInfo("");
      setShowLogin(false);
      setNotice("تم تسجيل الدخول.");
    });
  }

  function logoutMember() {
    void runAction(async () => {
      await logout();
      setSessionUserId(null);
      setActiveMember(null);
      setShowAdmin(false);
      setShowSubmit(false);
      setRegisteredMembers([]);
      setAllVotes([]);
      setAuditLogs([]);
      setNotice("تم تسجيل الخروج.");
    });
  }

  function submitPost(submission: PostSubmission) {
    if (!canPublish || actionLock.current) return;
    const title = submission.title.trim();
    const url = normalizeLinkedInUrl(submission.url);
    if (!title || !url || !submission.categories.length ||
        submission.categories.some((id) => !categories.some((item) => item.id === id))) {
      setNotice("تحقق من عنوان المنشور ورابط LinkedIn والفئات.");
      return;
    }
    if (!getLinkedInEmbedUrl(url) && !submission.postText.trim() && !submission.imageData) {
      setNotice("أضف نص المنشور أو صورته لأن التضمين الرسمي غير متاح لهذا الرابط.");
      return;
    }
    if (title.length > 200 || (submission.avatarData || "").length > 3000000 ||
        (submission.imageData || "").length > 6000000 || submission.postText.length > 20000) {
      setNotice("العنوان أو النص أو الصورة يتجاوز الحد المسموح. اختر صورة أصغر أو اختصر النص.");
      return;
    }
    void runAction(async () => {
      await publishPost({
        ...submission, title, url,
        description: submission.description.trim() || "منشور مضاف من أحد أعضاء مجتمع شغوف.",
        postText: submission.postText.trim(),
      });
      setShowSubmit(false);
      setActiveCategory(submission.categories[0]);
      await refreshAfter("تم رفع منشورك وإضافته إلى المرشحين 💙");
    });
  }

  function changeMember(member: RegisteredMember, role: "voter" | "publisher", blocked: boolean) {
    if (!isAdmin || member.role === "super_admin") return;
    void runAction(async () => {
      await updateUser(member.id, role, blocked);
      setRegisteredMembers((previous) => previous.map((item) =>
        item.id === member.id ? { ...item, role, blocked } : item));
      setAdminRevision((value) => value + 1);
      setNotice("تم تحديث صلاحيات الحساب.");
    });
  }

  function toggleVoting() {
    if (!isAdmin || publicError || publicLoading) return;
    const next = !votingEnabled;
    if (!window.confirm(next ? "هل تريد فتح التصويت للزوار؟" : "هل تريد إغلاق التصويت؟")) return;
    void runAction(async () => {
      await setVoting(next);
      setVotingEnabled(next);
      await refreshAfter(next ? "تم فتح التصويت." : "تم إغلاق التصويت.");
    });
  }

  function deleteSubmittedPost(post: Nominee) {
    if (!isAdmin || !window.confirm(`هل تريد حذف منشور "${post.title}"؟ سيُحذف معه جميع أصواته نهائياً.`)) return;
    void runAction(async () => {
      await deletePost(post.id);
      setSubmittedPosts((previous) => previous.filter((item) => item.id !== post.id));
      setCounts((previous) => previous.filter((item) => item.post_id !== post.id));
      await refreshAfter("تم حذف المنشور وأصواته.");
    });
  }

  function openVote(nominee: Nominee) {
    if (!votingEnabled || busy || publicError) return;
    setVoterName("");
    setConfirm({ nominee, category: activeCategory });
  }

  function submitVote(event: React.FormEvent) {
    event.preventDefault();
    if (!confirm || !votingEnabled) return;
    const name = voterName.trim().replace(/\s+/g, " ");
    if (name.length < 1 || name.length > 100) {
      setNotice("يرجى كتابة اسم صالح.");
      return;
    }
    const selection = confirm;
    void runAction(async () => {
      await saveVote(selection.nominee.id, selection.category, name);
      setLastVoteCategory(selection.category);
      setConfirm(null);
      setVoterName("");
      await refreshAfter(`تم تسجيل صوتك لـ ${selection.nominee.name} في فئة ${categoryName(selection.category)} 💙`);
    });
  }

  function chooseCategory(id: string) {
    setActiveCategory(id);
    setNotice("");
    document.getElementById("nominees")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <main>
      <header className="topbar">
        <a className="brand" href="#top" aria-label="شغوف"><Image src="/shaghoof_vote/shaghoof-logo.webp" alt="شعار شغوف" width={54} height={72} priority /><span>جوائز شغوف</span></a>
        {/* <nav><a href="#story">عن التحدي</a><a href="#categories">فئات الجوائز</a><a href="#nominees">التصويت</a></nav> */}
        {sessionUserId ? (
          <div className="account-actions">
            {canPublish && <button className="nav-cta" onClick={() => setShowSubmit(true)}>ضيف منشورك <Upload size={16}/></button>}
            {isAdmin && <button className="admin-nav-button" onClick={() => setShowAdmin(true)}>إدارة الحسابات</button>}
            {currentMember && !canPublish && <button className="admin-nav-button" type="button" disabled={busy} onClick={refreshPublisherStatus} title="تحديث حالة طلب النشر">{currentMember.blocked ? "الحساب محظور · تحديث" : "بانتظار الموافقة · تحديث"}</button>}
            <button className="account-button" onClick={logoutMember} disabled={busy} title="تسجيل الخروج">{currentMember?.name || "تسجيل الخروج"}</button>
          </div>
        ) : (
          <button className="nav-cta" onClick={() => { switchAuthMode("login"); setShowLogin(true); }} disabled={sessionUserId === undefined || busy}>دخول / تسجيل <LogIn size={16}/></button>
        )}
      </header>

      <section className="hero" id="top">
        <div className="hero-orb orb-one"/><div className="hero-orb orb-two"/>
        <div className="hero-content">
          <div className="eyebrow"><span className="live-dot"/> SHAGHOOF COMMUNITY AWARDS · 2026</div>
          <h1>صوّتوا <span>لشغفنا</span><b className="title-star">✳</b></h1>
          <p className="hero-lead">12 يوم من النشر، التعلّم والاستمرارية.<br/>وهلأ دوركم تختاروا المنشورات اللي استحقت التميّز.</p>
          <div className="hero-actions"><a className="primary-btn" href="#categories">اكتشف الجوائز <ArrowLeft size={18}/></a><a className="text-btn" href="#story">احكولنا عن التحدي <ArrowLeft size={16}/></a><a className="text-btn" href="#streak">أبطال تحدي الاستمرارية <ArrowLeft size={16}/></a></div>
          <div className="hero-meta"><span><Users size={16}/> مجتمع شغوف</span><i/><span><Trophy size={16}/> 7 فئات</span><i/><span><Heart size={16}/> صوتك بيفرق</span></div>
        </div>
        <div className="hero-character"><div className="character-halo"/><Image src="/shaghoof_vote/shaghoof-logo.webp" alt="شخصية شغوف" width={290} height={383} priority/><div className="speech-bubble">يلا نحتفل! <span>✦</span></div><div className="floating-chip chip-top">12 يوم من الشغف</div><div className="floating-chip chip-bottom">Your vote matters</div></div>
        <div className="hero-bottom"><span>SCROLL TO EXPLORE</span><span className="scroll-line"/></div>
      </section>

      <section className="story-section section-wrap" id="story">
        <div className="section-kicker">01 / THE STORY</div>
        <div className="story-grid"><div><h2>مو مجرد تحدّي نشر.<br/><span>هاي حكاية استمرارية.</span></h2></div><div className="story-copy"><p>مجتمع شغوف قرر يخوض تحدّي 12 يوم على LinkedIn. كل يوم منشور جديد، فكرة جديدة، وتجربة تنشارك.</p><p>والأحلى؟ إننا ما كنا لحالنا. كنا نشجع بعض، نتابع بعض، ونذكّر بعض إن الاستمرارية بتبدأ بخطوة صغيرة.</p><div className="story-sign">من شغوف، لكل شخص آمن إن صوته يستحق ينسمع. <span>💙</span></div></div></div>
        <div className="stats-strip"><div><strong>12</strong><span>يوم من النشر</span></div><div><strong>01</strong><span>مجتمع واحد</span></div><div><strong>∞</strong><span>أفكار وتجارب</span></div><div className="stats-mascot">✳</div></div>
      </section>

      <section className="streak-section" id="streak">
        <div className="section-wrap">
          <div className="streak-heading">
            <div className="streak-heading-copy">
              <div className="section-kicker">12 DAYS · ONE COMMUNITY</div>
              <h2>أبطال تحدي <span>الاستمرارية</span></h2>
              <h3 style={{ fontFamily: 'cairo' }} className="streak-title">12 يوماً. 12 منشوراً. شغف واحد لا يتوقف! <Flame size={25} aria-hidden="true"/></h3>
              <p className="streak-intro">من 20 إلى 31 كانون الأول، 12 يوماً من مشاركة الأفكار والمعرفة وصناعة محتوى قيّم على LinkedIn.</p>
            </div>
            <div className="streak-completion"><Flame size={25} aria-hidden="true"/><strong>12 / 12</strong><span>DAYS COMPLETED</span></div>
          </div>
          <div className="streak-calendar" aria-label="تقويم الأيام المكتملة من 20 إلى 31 كانون الأول 2026">
            <div className="calendar-month-heading"><span>DECEMBER</span><strong>2026</strong><small>12 CONSECUTIVE DAYS</small></div>
            <div className="calendar-weekdays" dir="rtl" aria-hidden="true">
              {["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"].map((weekday) => <span key={weekday}>{weekday}</span>)}
            </div>
            <div className="calendar-days" dir="rtl">
              <svg className="calendar-connectors" viewBox="0 0 700 230" preserveAspectRatio="none" aria-hidden="true">
                <path d="M650 58 H50 V172 H650"/>
              </svg>
              {streakDates.map(({ day, date }) => (
                <div className="calendar-day" key={date} aria-label={`December ${day}, completed`}>
                  <div className="calendar-day-surface">
                    <span className="calendar-day-number">{day}</span>
                    <Flame className="calendar-day-flame" size={23} aria-hidden="true"/>
                    <span className="calendar-day-status">COMPLETED</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          {/* <div className="streak-participants-heading"><span className="section-kicker">THE PEOPLE BEHIND THE STREAK</span><h3>12 طالباً صنعوا الفرق</h3></div>
          <div className="streak-participant-grid">
            {streakParticipants.map((participant, index) => (
              <article className="streak-participant-card" key={participant.url}>
                <div className="streak-card-top"><span className="streak-card-number">{String(index + 1).padStart(2, "0")}</span><Flame size={16} aria-hidden="true"/></div>
                <h3 dir="auto">{participant.name}</h3>
                <a className="streak-profile-link" href={participant.url} target="_blank" rel="noreferrer" aria-label={`LinkedIn profile for ${participant.name}`}>
                  <Image src="/shaghoof_vote/linkedin-logo.svg" alt="" width={18} height={18}/>
                  <span>View LinkedIn Profile</span>
                  <ExternalLink size={13}/>
                </a>
              </article>
            ))}
          </div> */}
        </div>
      </section>

      <section className="categories-section" id="categories"><div className="section-wrap"><div className="section-heading"><div><div className="section-kicker">02 / THE AWARDS</div><h2>كل شغف إله <span>مساحته.</span></h2><p>اختاروا الفئة، وشوفوا المشاركات المرشّحة إلها.</p></div><div className="category-count"><strong>07</strong><span>AWARD CATEGORIES</span></div></div>
        <div className="category-grid">{(showAllCategories ? categories : categories.slice(0, 6)).map((category, index) => <button key={category.id} className={`category-card ${category.color} ${activeCategory === category.id ? "selected" : ""}`} onClick={() => chooseCategory(category.id)}><div className="category-top"><span className="category-number">0{index + 1}</span><span className="category-icon">{category.icon}</span></div><div><div className="category-en">{category.en}</div><h3>{category.name}</h3><p>{category.description}</p></div><span className="category-link">شاهد المرشحين <ArrowLeft size={16}/></span></button>)}</div>
        {!showAllCategories && <button className="show-more" onClick={() => setShowAllCategories(true)}>عرض كل الفئات <ChevronDown size={17}/></button>}
      </div></section>

      <section className="nominees-section section-wrap" id="nominees"><div className="section-kicker">03 / THE NOMINEES</div><div className="section-heading nominees-heading"><div><h2>مين بياخد <span>الجائزة؟</span></h2><p>تصفّحوا المشاركات وصوّتوا للمنشور اللي عجبكم.</p></div><div className="voting-note"><span className="note-dot"/> صوت واحد لكل اسم في كل فئة</div></div>
        <div className="category-tabs">{categories.map((category) => <button key={category.id} className={activeCategory === category.id ? "active" : ""} onClick={() => setActiveCategory(category.id)}>{category.name}</button>)}</div>
        <div className="active-category-info"><div><span>{active.en}</span><h3>{active.name}</h3><p>{active.description}</p></div><div className="nominee-total">{visibleNominees.length.toString().padStart(2, "0")} <small>مرشحين</small></div></div>
        {publicError && <div className="empty-state" role="alert">{publicError} <button className="show-more" onClick={() => void refreshPublic()}>إعادة المحاولة</button></div>}
        {publicLoading && <div className="empty-state">جاري تحميل المنشورات…</div>}
        <div className="nominee-grid">{visibleNominees.map((nominee) => (
          <LinkedInPostCard key={nominee.id} post={nominee}>
            <button className="vote-btn" onClick={() => openVote(nominee)} disabled={!votingEnabled || busy || Boolean(publicError)}>
              {votingEnabled ? <>صوّت لهذا المنشور <Heart size={16}/></> : <>التصويت مغلق حالياً <Heart size={16}/></>}
            </button>
          </LinkedInPostCard>
        ))}</div>
        {!publicLoading && !publicError && visibleNominees.length === 0 && <div className="empty-state">قريباً رح نضيف المرشحين لهالفئة. خليك قريب 💙</div>}
        {lastVoteCategory === activeCategory && <div className="voted-banner"><Check size={18}/> شكراً! تم تسجيل صوتك في فئة {active.name}. <button onClick={() => setActiveCategory(categories[(categories.findIndex((item) => item.id === activeCategory) + 1) % categories.length].id)}>صوّت بفئة ثانية <ArrowLeft size={15}/></button></div>}
      </section>

      <section className="closing-section"><div className="closing-inner"><div className="closing-spark">✳</div><div className="section-kicker">ONE COMMUNITY · MANY STORIES</div><h2>كل منشور وراه<br/><span>شغف حقيقي.</span></h2><p>شكراً لأنكم كنتوا جزء من رحلتنا، وصوتكم جزء من احتفالنا.</p><a className="primary-btn light" href="#categories">ارجع لفئات الجوائز <ArrowLeft size={18}/></a><Image src="/shaghoof_vote/shaghoof-logo.webp" alt="شغوف" width={105} height={139}/></div></section>
      <footer><div className="footer-brand"><Image src="/shaghoof_vote/shaghoof-logo.webp" alt="شغوف" width={36} height={48}/><span>شغوف</span></div><span>صُنع بشغف من مجتمع شغوف © 2026</span><div className="footer-actions">{isAdmin && <button onClick={() => setShowAdmin(true)}>إدارة الحسابات</button>}<a href="#top">للأعلى ↑</a></div></footer>

      {showLogin && !sessionUserId && (
        <div className="modal-backdrop" onClick={closeAuth}>
          <div className="account-modal" role="dialog" aria-modal="true" aria-label={authMode === "signup" ? "طلب حساب ناشر" : "تسجيل الدخول"} onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" disabled={busy} onClick={closeAuth} aria-label="إغلاق"><X size={19}/></button>
            <div className="modal-icon"><LogIn size={25}/></div>
            <div className="section-kicker">SHAGHOOF MEMBERS</div>
            <h3>{authMode === "signup" ? "إنشاء حساب ناشر" : "تسجيل الدخول"}</h3>
            <div className="login-tabs">
              <button type="button" className={authMode === "login" ? "active" : ""} disabled={busy} onClick={() => switchAuthMode("login")}>لدي حساب</button>
              <button type="button" className={authMode === "signup" ? "active" : ""} disabled={busy} onClick={() => switchAuthMode("signup")}>حساب ناشر جديد</button>
            </div>
            {signupInfo && <p role="status">{signupInfo}</p>}
            {authMode === "login" ? (
              <form onSubmit={loginMember}>
                <p>تسجيل الدخول مخصص للإدارة والناشرين. التصويت متاح للجميع دون حساب.</p>
                <label>البريد الإلكتروني<input type="email" autoComplete="email" value={loginValue} onChange={(event) => setLoginValue(event.target.value)} placeholder="name@email.com" required disabled={busy}/></label>
                <label>كلمة المرور<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required disabled={busy}/></label>
                <button className="primary-btn" type="submit" disabled={busy}>{busy ? "جاري تسجيل الدخول…" : "تسجيل الدخول"} <ArrowLeft size={17}/></button>
              </form>
            ) : (
              <form onSubmit={signupPublisher}>
                <p>أنشئ حسابك ثم انتظر موافقة الإدارة لتفعيل صلاحية نشر المشاركات.</p>
                <label>الاسم الكامل<input value={signupName} onChange={(event) => setSignupName(event.target.value)} autoComplete="name" placeholder="اسمك" maxLength={100} required disabled={busy}/></label>
                <label>اسم حسابك على LinkedIn<input value={signupHandle} onChange={(event) => setSignupHandle(event.target.value)} placeholder="مثال: shaghoof" maxLength={200} required disabled={busy}/></label>
                <label>البريد الإلكتروني<input type="email" autoComplete="email" value={loginValue} onChange={(event) => setLoginValue(event.target.value)} placeholder="name@email.com" required disabled={busy}/></label>
                <label>كلمة المرور<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required disabled={busy}/></label>
                <label>تأكيد كلمة المرور<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required disabled={busy}/></label>
                <button className="primary-btn" type="submit" disabled={busy}>{busy ? "جاري إرسال الطلب…" : "إنشاء حساب ناشر"} <ArrowLeft size={17}/></button>
              </form>
            )}
          </div>
        </div>
      )}

      {showSubmit && canPublish && <div className="modal-backdrop" onClick={() => { if (!busy) setShowSubmit(false); }}><div className="account-modal submit-modal" role="dialog" aria-modal="true" aria-label="إضافة منشور" onClick={(event) => event.stopPropagation()}><button className="modal-close" disabled={busy} onClick={() => setShowSubmit(false)} aria-label="إغلاق"><X size={19}/></button><div className="modal-icon"><Upload size={25}/></div><div className="section-kicker">ADD YOUR POST</div><h3>ضيف منشورك</h3>{busy && <p role="status">جاري حفظ المنشور…</p>}<LinkedInPostForm categories={categories} onSubmit={submitPost} /></div></div>}

      {showAdmin && isAdmin && (
        <div className="modal-backdrop" onClick={() => { if (!busy) setShowAdmin(false); }}>
          <div className="account-modal admin-modal" role="dialog" aria-modal="true" aria-label="لوحة إدارة شغوف" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" disabled={busy} onClick={() => setShowAdmin(false)} aria-label="إغلاق"><X size={19}/></button>
            <div className="modal-icon"><Users size={25}/></div>
            <div className="section-kicker">ADMIN · RESULTS & MEMBERS</div>
            <h3>لوحة إدارة شغوف</h3>
            <div className="vote-summary">
              <div><strong>{publicError ? "—" : totalVotes}</strong><span>إجمالي الأصوات</span></div>
              <div><strong>{publicError || publicLoading ? "غير متاح" : votingEnabled ? "مفتوح" : "مغلق"}</strong><span>حالة التصويت</span></div>
            </div>
            <div className="admin-form">
              <button className="primary-btn" type="button" disabled={busy || publicLoading || Boolean(publicError)} onClick={toggleVoting}>{votingEnabled ? "إغلاق التصويت" : "فتح التصويت"}</button>
              <button className="cancel-btn" type="button" disabled={busy || adminLoading} onClick={() => { void refreshPublic(); setAdminRevision((value) => value + 1); }}>تحديث البيانات</button>
            </div>
            {adminLoading && <p role="status">جاري تحميل بيانات الإدارة…</p>}
            {adminError && <p role="alert">{adminError}</p>}
            {!adminLoading && !adminError && <>
              <div className="member-list">
                <h4>الحسابات المسجلة ({registeredMembers.length})</h4>
                <p>طلبات النشر بانتظار الموافقة: {registeredMembers.filter((member) => member.role === "voter" && !member.blocked).length}</p>
                {registeredMembers.length === 0 ? <p>لا توجد حسابات مسجلة.</p> : registeredMembers.map((member) => (
                  <div className="member-row" key={member.id}>
                    <div><strong>{member.name}</strong><span>{member.email}</span>{member.handle && <span>@{member.handle}</span>}<span>{member.blocked ? "محظور" : member.role === "super_admin" ? "Super Admin" : member.role === "publisher" ? "شغوف — ناشر" : "بانتظار موافقة النشر"}</span></div>
                    {member.role !== "super_admin" && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                      <button type="button" style={{ width: "auto", height: "auto", padding: "6px 9px" }} disabled={busy} onClick={() => changeMember(member, member.role === "publisher" ? "voter" : "publisher", member.blocked)}>{member.role === "publisher" ? "سحب النشر" : "الموافقة على النشر"}</button>
                      <button type="button" style={{ width: "auto", height: "auto", padding: "6px 9px" }} disabled={busy} onClick={() => changeMember(member, member.role === "publisher" ? "publisher" : "voter", !member.blocked)}>{member.blocked ? "إلغاء الحظر" : "حظر"}</button>
                    </div>}
                  </div>
                ))}
                <small>تحقق من هوية عضو شغوف قبل الموافقة على النشر، لأن البريد الإلكتروني غير موثّق. حسابات Super Admin تُنشأ من Supabase فقط.</small>
              </div>
              <div className="admin-vote-list">
                <h4>عدد أصوات المرشحين حسب الفئة</h4>
                {submittedPosts.length === 0 && <p>لا توجد منشورات.</p>}
                {submittedPosts.flatMap((nominee) => (Array.isArray(nominee.category) ? nominee.category : [nominee.category]).map((category) => (
                  <div className="admin-vote-row" key={`${nominee.id}:${category}`}>
                    <div><strong>{nominee.title}</strong><span>{nominee.name} · {categoryName(category)}</span></div>
                    <b>{publicError ? "—" : voteCountsByPost[`${nominee.id}:${category}`] || 0}</b>
                  </div>
                )))}
              </div>
              <div className="admin-vote-list">
                <h4>المصوتون ({allVotes.length})</h4>
                {allVotes.length === 0 && <p>لا توجد أصوات مسجلة.</p>}
                {allVotes.slice(votePage * 50, (votePage + 1) * 50).map((vote) => (
                  <div className="admin-vote-row" key={`${vote.voter_name}:${vote.category}`}>
                    <div><strong>{vote.voter_name}</strong><span>{categoryName(vote.category)} · {submittedPosts.find((post) => post.id === vote.post_id)?.title || `#${vote.post_id}`}</span></div>
                  </div>
                ))}
                {allVotes.length > 50 && <div className="modal-actions">
                  <button className="cancel-btn" type="button" disabled={votePage === 0} onClick={() => setVotePage((page) => page - 1)}>السابق</button>
                  <span>{votePage + 1} / {Math.ceil(allVotes.length / 50)}</span>
                  <button className="cancel-btn" type="button" disabled={(votePage + 1) * 50 >= allVotes.length} onClick={() => setVotePage((page) => page + 1)}>التالي</button>
                </div>}
              </div>
              <div className="admin-vote-list">
                <h4>المنشورات المضافة ({submittedPosts.length})</h4>
                {submittedPosts.length === 0 ? <p>لا توجد منشورات مضافة.</p> : submittedPosts.map((post) => (
                  <div className="admin-vote-row admin-post-row" key={post.id}>
                    <div><strong>{post.title}</strong><span>{post.name}</span></div>
                    <button className="admin-delete-post" type="button" disabled={busy} onClick={() => deleteSubmittedPost(post)} aria-label={`حذف منشور ${post.title}`}><Trash2 size={16}/></button>
                  </div>
                ))}
              </div>
              <div className="admin-vote-list">
                <h4>آخر 50 عملية إدارية</h4>
                {auditLogs.length === 0 && <p>لا توجد عمليات مسجلة.</p>}
                {auditLogs.slice(0, 50).map((log) => (
                  <div className="admin-vote-row" key={log.id}>
                    <div><strong>{log.action}</strong><span>{log.target || "—"}</span></div>
                    <small>{new Date(log.created_at).toLocaleString("ar")}</small>
                  </div>
                ))}
              </div>
            </>}
          </div>
        </div>
      )}

      {confirm && <div className="modal-backdrop vote-confirm-backdrop" onClick={() => { if (!busy) { setConfirm(null); setVoterName(""); } }}>
        <div className="account-modal vote-modal" role="dialog" aria-modal="true" aria-label="تأكيد التصويت" onClick={(event) => event.stopPropagation()}>
          <button className="modal-close" disabled={busy} onClick={() => { setConfirm(null); setVoterName(""); }} aria-label="إغلاق"><X size={19}/></button>
          <div className="modal-icon"><Trophy size={25}/></div>
          <div className="section-kicker">CONFIRM YOUR VOTE</div>
          <h3>متأكد من اختيارك؟</h3>
          <p>رح تصوّت لمنشور <strong>{confirm.nominee.title}</strong> ضمن فئة <strong>{categoryName(confirm.category)}</strong>.</p>
          <form onSubmit={submitVote}>
            <label>اسمك الكامل<input value={voterName} onChange={(event) => setVoterName(event.target.value)} placeholder="اكتب اسمك" autoComplete="name" maxLength={100} required disabled={busy}/></label>
            <small>لا تحتاج إلى حساب. يُحفظ اسمك مع صوتك ويمكن للإدارة الاطلاع عليه.</small>
            <div className="modal-actions">
              <button className="primary-btn" type="submit" disabled={busy || !votingEnabled}>{busy ? "جاري تسجيل صوتك…" : "تأكيد التصويت"} <Check size={17}/></button>
              <button className="cancel-btn" type="button" disabled={busy} onClick={() => { setConfirm(null); setVoterName(""); }}>رجوع</button>
            </div>
          </form>
          <small>تأكد من اختيارك، ما في تعديل بعد التأكيد.</small>
        </div>
      </div>}
      {notice && <div className="toast" role="status">{notice}</div>}
      {showIntro && <div className="intro-overlay"><div className="intro-panel"><button className="intro-skip" onClick={() => setShowIntro(false)}>تخطي <ArrowLeft size={15}/></button><div className="intro-brand"><Image src="/shaghoof_vote/shaghoof-logo.webp" alt="شغوف" width={62} height={82}/><span>SHAGHOOF AWARDS</span></div><div className="slide-content"><div className="section-kicker">{slides[slide].eyebrow}</div><h2>{slides[slide].title.split(slides[slide].accent)[0]}<span>{slides[slide].accent}</span>{slides[slide].title.split(slides[slide].accent)[1]}</h2><p>{slides[slide].text}</p></div><div className="slide-footer"><div className="slide-dots">{slides.map((item, index) => <button key={item.eyebrow} className={slide === index ? "current" : ""} onClick={() => setSlide(index)} aria-label={`الشريحة ${index + 1}`}/>)}</div><div className="slide-controls"><span>0{slide + 1} <i>/</i> 04</span><button onClick={() => slide === slides.length - 1 ? setShowIntro(false) : setSlide((current) => current + 1)}>{slide === slides.length - 1 ? "ابدأ التصويت" : "التالي"} <ArrowLeft size={17}/></button></div></div><div className="intro-deco">✳</div></div></div>}
    </main>
  );
}
