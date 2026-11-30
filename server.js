require("dotenv").config();
const express=require("express"), helmet=require("helmet"), cors=require("cors"), rateLimit=require("express-rate-limit");
const {Pool}=require("pg"), bcrypt=require("bcryptjs"), jwt=require("jsonwebtoken"), path=require("path");
const app=express();
app.use(helmet({contentSecurityPolicy:false}));
app.use(cors({origin:true}));
app.use(express.json({limit:"1mb"}));
app.use("/api",rateLimit({windowMs:15*60*1000,max:250}));
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_URL?{rejectUnauthorized:false}:false});
const query=(sql,args=[])=>pool.query(sql,args);
const auth=(req,res,next)=>{try{const h=req.headers.authorization||"";const token=h.startsWith("Bearer ")?h.slice(7):null;if(!token) return res.status(401).json({error:"Authentication required"});req.user=jwt.verify(token,process.env.JWT_SECRET);next()}catch(e){res.status(401).json({error:"Invalid or expired session"})}};
const org=(req,res,next)=>{if(!req.user.organization_id)return res.status(403).json({error:"Organization access required"});next()};
app.get("/api/health",(req,res)=>res.json({ok:true,service:"WORKFLOW DZ API"}));
app.post("/api/register",async(req,res)=>{try{
 const {organization,fullName,email,password,phone}=req.body;
 if(!organization||!fullName||!email||!password||password.length<8)return res.status(400).json({error:"Complete all fields. Password must be at least 8 characters."});
 const exists=await query("SELECT id FROM users WHERE email=$1",[email.toLowerCase()]);
 if(exists.rowCount)return res.status(409).json({error:"Email already registered"});
 const o=await query("INSERT INTO organizations(name,email,phone) VALUES($1,$2,$3) RETURNING id,status",[organization,email.toLowerCase(),phone||null]);
 const hash=await bcrypt.hash(password,12);
 const u=await query("INSERT INTO users(organization_id,full_name,email,password_hash,role) VALUES($1,$2,$3,$4,'org_admin') RETURNING id,organization_id,full_name,email,role",[o.rows[0].id,fullName,email.toLowerCase(),hash]);
 res.status(201).json({message:"Registration submitted. Your organization awaits approval.",organizationStatus:o.rows[0].status,user:u.rows[0]});
 }catch(e){console.error(e);res.status(500).json({error:"Registration failed. Check database setup."})}});
app.post("/api/login",async(req,res)=>{try{
 const {email,password}=req.body;const r=await query("SELECT u.*,o.name AS organization_name,o.status AS organization_status FROM users u LEFT JOIN organizations o ON o.id=u.organization_id WHERE u.email=$1",[String(email||"").toLowerCase()]);
 if(!r.rowCount||!await bcrypt.compare(password||"",r.rows[0].password_hash))return res.status(401).json({error:"Email or password is incorrect"});
 const u=r.rows[0];if(!u.active)return res.status(403).json({error:"Account is disabled"});
 if(u.role!=="super_admin"&&u.organization_status!=="active")return res.status(403).json({error:"Your organization is awaiting administrator approval."});
 const payload={id:u.id,organization_id:u.organization_id,role:u.role,name:u.full_name,email:u.email,organization_name:u.organization_name};
 const token=jwt.sign(payload,process.env.JWT_SECRET,{expiresIn:"12h"});res.json({token,user:payload});
 }catch(e){console.error(e);res.status(500).json({error:"Login failed"})}});
app.get("/api/me",auth,(req,res)=>res.json({user:req.user}));
app.get("/api/dashboard",auth,org,async(req,res)=>{try{
 const id=req.user.organization_id;
 const [users,corr,tasks,docs,open,done]=await Promise.all([
 query("SELECT COUNT(*)::int n FROM users WHERE organization_id=$1",[id]),
 query("SELECT COUNT(*)::int n FROM correspondence WHERE organization_id=$1",[id]),
 query("SELECT COUNT(*)::int n FROM tasks WHERE organization_id=$1",[id]),
 query("SELECT COUNT(*)::int n FROM documents WHERE organization_id=$1",[id]),
 query("SELECT COUNT(*)::int n FROM tasks WHERE organization_id=$1 AND status <> 'done'",[id]),
 query("SELECT COUNT(*)::int n FROM tasks WHERE organization_id=$1 AND status='done'",[id])]);
 res.json({users:users.rows[0].n,correspondence:corr.rows[0].n,tasks:tasks.rows[0].n,documents:docs.rows[0].n,openTasks:open.rows[0].n,completedTasks:done.rows[0].n});
 }catch(e){res.status(500).json({error:"Dashboard unavailable"})}});
app.get("/api/correspondence",auth,org,async(req,res)=>{const r=await query("SELECT * FROM correspondence WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 200",[req.user.organization_id]);res.json(r.rows)});
app.post("/api/correspondence",auth,org,async(req,res)=>{try{const {reference_no,direction,subject,sender,recipient,body,priority,due_date,assigned_to}=req.body;if(!reference_no||!subject||!direction)return res.status(400).json({error:"Reference, direction and subject are required"});const r=await query("INSERT INTO correspondence(organization_id,reference_no,direction,subject,sender,recipient,body,priority,due_date,created_by,assigned_to) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *",[req.user.organization_id,reference_no,direction,subject,sender||null,recipient||null,body||null,priority||"normal",due_date||null,req.user.id,assigned_to||null]);res.status(201).json(r.rows[0])}catch(e){res.status(500).json({error:"Could not save correspondence"})}});
app.get("/api/tasks",auth,org,async(req,res)=>{const r=await query("SELECT * FROM tasks WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 200",[req.user.organization_id]);res.json(r.rows)});
app.post("/api/tasks",auth,org,async(req,res)=>{try{const {title,description,priority,due_date,assigned_to}=req.body;if(!title)return res.status(400).json({error:"Task title is required"});const r=await query("INSERT INTO tasks(organization_id,title,description,priority,due_date,assigned_to,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",[req.user.organization_id,title,description||null,priority||"normal",due_date||null,assigned_to||null,req.user.id]);res.status(201).json(r.rows[0])}catch(e){res.status(500).json({error:"Could not create task"})}});
app.patch("/api/tasks/:id",auth,org,async(req,res)=>{const {status}=req.body;if(!["todo","in_progress","done","blocked"].includes(status))return res.status(400).json({error:"Invalid task status"});const r=await query("UPDATE tasks SET status=$1 WHERE id=$2 AND organization_id=$3 RETURNING *",[status,req.params.id,req.user.organization_id]);if(!r.rowCount)return res.status(404).json({error:"Task not found"});res.json(r.rows[0])});
app.get("/api/notifications",auth,org,async(req,res)=>{const r=await query("SELECT * FROM notifications WHERE organization_id=$1 AND (user_id=$2 OR user_id IS NULL) ORDER BY created_at DESC LIMIT 100",[req.user.organization_id,req.user.id]);res.json(r.rows)});
app.get("/api/users",auth,org,async(req,res)=>{if(!["org_admin","super_admin"].includes(req.user.role))return res.status(403).json({error:"Not allowed"});const r=await query("SELECT id,full_name,email,role,department,active,created_at FROM users WHERE organization_id=$1 ORDER BY created_at DESC",[req.user.organization_id]);res.json(r.rows)});
app.use(express.static(path.join(__dirname,"public")));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
const port=process.env.PORT||3000;app.listen(port,()=>console.log("WORKFLOW DZ listening on "+port));
