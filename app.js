// Función simple de hash/ofuscación para cumplir requisito de seguridad de contraseñas
const hashPassword = (pass) => btoa(pass + "_EDU_FUTURO");

// Datos iniciales por defecto
const defaultUsers = [
    { id: 1, username: "admin", password: hashPassword("1234"), role: "admin", name: "Administrador General" },
    { id: 2, username: "profe1", password: hashPassword("1234"), role: "teacher", name: "Prof. Roberto Méndez" },
    { id: 3, username: "est1", password: hashPassword("1234"), role: "student", name: "Ana Gómez", courseIds: [1, 2], grades: { "1": 9.2, "2": 0 }, courseId: 1, grade: 9.2 },
    { id: 4, username: "est2", password: hashPassword("1234"), role: "student", name: "Carlos Ruiz", courseIds: [1, 2], grades: { "1": 0, "2": 6.5 }, courseId: 1, grade: 0 }
];

const defaultCourses = [
    { id: 1, name: "Calidad de Software", schedule: "Lunes y Miércoles 08:00 - 10:00" },
    { id: 2, name: "Base de Datos Avanzadas", schedule: "Martes y Jueves 10:00 - 12:00" }
];

// La información se carga desde el servidor compartido, no desde localStorage.
let users = [...defaultUsers];
let courses = [...defaultCourses];
let currentUser = null;
let dataReady = false;

async function loadSharedData() {
    try {
        const response = await fetch("/api/data", { cache: "no-store" });
        if (!response.ok) throw new Error("No se pudo cargar la información compartida.");

        const data = await response.json();
        const localUsers = JSON.parse(localStorage.getItem("edu_users") || "null");
        const localCourses = JSON.parse(localStorage.getItem("edu_courses") || "null");
        const shouldMigrate = localStorage.getItem("edu_shared_migrated") !== "true"
            && (Array.isArray(localUsers) || Array.isArray(localCourses));

        if (shouldMigrate) {
            const sharedUsers = Array.isArray(data.users) ? data.users : [...defaultUsers];
            const sharedCourses = Array.isArray(data.courses) ? data.courses : [...defaultCourses];
            users = mergeLegacyUsers(sharedUsers, Array.isArray(localUsers) ? localUsers : []);
            courses = mergeLegacyCourses(sharedCourses, Array.isArray(localCourses) ? localCourses : []);
            if (!await saveData({ allowLegacyEnrollments: true })) {
                throw new Error("No se pudieron migrar los datos locales al servidor.");
            }
            localStorage.setItem("edu_shared_migrated", "true");
        } else {
            users = Array.isArray(data.users) ? data.users : [...defaultUsers];
            courses = Array.isArray(data.courses) ? data.courses : [...defaultCourses];
        }
        dataReady = true;
    } catch (error) {
        console.error(error);
        users = [...defaultUsers];
        courses = [...defaultCourses];
        dataReady = true;
        alert("No se pudo conectar con el servidor. Se están usando temporalmente las credenciales iniciales.");
    }
}

function mergeLegacyUsers(sharedUsers, localUsers) {
    const merged = [...sharedUsers];
    localUsers.forEach(localUser => {
        const alreadyExists = merged.some(user =>
            String(user.id) === String(localUser.id) || user.username === localUser.username
        );
        if (!alreadyExists) merged.push(localUser);
    });
    return merged;
}

function mergeLegacyCourses(sharedCourses, localCourses) {
    const merged = [...sharedCourses];
    localCourses.forEach(localCourse => {
        if (!merged.some(course => String(course.id) === String(localCourse.id))) {
            merged.push(localCourse);
        }
    });
    return merged;
}

const saveData = async ({ allowLegacyEnrollments = false } = {}) => {
    try {
        const response = await fetch("/api/data", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ users, courses, allowLegacyEnrollments })
        });
        if (!response.ok) throw new Error("No se pudo guardar la información.");
        return true;
    } catch (error) {
        console.error(error);
        alert("Los cambios no se pudieron guardar en el servidor.");
        return false;
    }
};

function snapshotData() {
    return JSON.parse(JSON.stringify({ users, courses }));
}

function restoreData(snapshot) {
    users = snapshot.users;
    courses = snapshot.courses;
}

function getStudentCourseIds(student) {
    const courseIds = Array.isArray(student.courseIds)
        ? student.courseIds
        : student.courseId == null ? [] : [student.courseId];
    return [...new Set(courseIds.map(Number))]
        .filter(courseId => Number.isSafeInteger(courseId) && courseId > 0);
}

function getStudentGrades(student) {
    const grades = student.grades && typeof student.grades === "object" && !Array.isArray(student.grades)
        ? { ...student.grades }
        : {};
    if (student.courseId != null && student.grade != null
        && !Object.prototype.hasOwnProperty.call(grades, String(student.courseId))) {
        grades[String(student.courseId)] = Number(student.grade);
    }
    return grades;
}

function getStudentGrade(student, courseId) {
    const grades = getStudentGrades(student);
    const grade = Number(grades[String(courseId)]);
    return Number.isFinite(grade) ? grade : 0;
}

function setStudentCourseIds(student, courseIds) {
    const grades = getStudentGrades(student);
    student.courseIds = [...new Set(courseIds.map(Number))];
    student.grades = grades;
    student.courseId = student.courseIds.length ? student.courseIds[0] : null;
    student.grade = student.courseId == null ? 0 : getStudentGrade(student, student.courseId);
}

function parseSchedule(schedule) {
    const normalized = schedule.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const times = normalized.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g) || [];
    const dayNames = normalized.match(/\b(?:lunes|lun|martes|mar|miercoles|mie|jueves|jue|viernes|vie|sabado|sab|domingo|dom)\b/g) || [];
    const dayNumbers = {
        domingo: 0, dom: 0,
        lunes: 1, lun: 1,
        martes: 2, mar: 2,
        miercoles: 3, mie: 3,
        jueves: 4, jue: 4,
        viernes: 5, vie: 5,
        sabado: 6, sab: 6
    };

    if (times.length !== 2 || dayNames.length === 0) return null;

    const toMinutes = (time) => {
        const [hours, minutes] = time.split(":").map(Number);
        return hours * 60 + minutes;
    };
    const startMinutes = toMinutes(times[0]);
    const endMinutes = toMinutes(times[1]);
    if (startMinutes >= endMinutes) return null;

    return {
        days: [...new Set(dayNames.map(day => dayNumbers[day]))],
        startMinutes,
        endMinutes
    };
}

function schedulesOverlap(firstSchedule, secondSchedule) {
    const sharesDay = firstSchedule.days.some(day => secondSchedule.days.includes(day));
    const overlaps = firstSchedule.startMinutes < secondSchedule.endMinutes
        && secondSchedule.startMinutes < firstSchedule.endMinutes;
    return sharesDay && overlaps;
}

function findScheduleConflicts(teacherId, course, excludedCourseIds = []) {
    const candidateSchedule = parseSchedule(course.schedule);
    if (!candidateSchedule) return null;

    const excludedIds = excludedCourseIds.map(id => String(id));
    return courses.filter(existingCourse => {
        if (String(existingCourse.teacherId) !== String(teacherId)) return false;
        if (String(existingCourse.id) === String(course.id)
            || excludedIds.includes(String(existingCourse.id))) return false;

        const existingSchedule = parseSchedule(existingCourse.schedule);
        return !existingSchedule || schedulesOverlap(candidateSchedule, existingSchedule);
    });
}

function hasScheduleConflict(teacherId, course, excludedCourseIds = []) {
    const conflicts = findScheduleConflicts(teacherId, course, excludedCourseIds);
    return conflicts === null || conflicts.length > 0;
}

// Elementos del DOM
const loginSection = document.getElementById("login-section");
const adminSection = document.getElementById("admin-section");
const teacherSection = document.getElementById("teacher-section");
const studentSection = document.getElementById("student-section");
const userInfo = document.getElementById("user-info");
const welcomeMsg = document.getElementById("welcome-msg");

// 1. AUTENTICACIÓN Y CONTROL DE ROLES
document.getElementById("login-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!dataReady) {
        alert("Esperando a que termine de cargar la información compartida.");
        return;
    }
    const userIn = document.getElementById("username").value.trim();
    const passIn = document.getElementById("password").value.trim();

    fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: userIn, passwordHash: hashPassword(passIn) })
    })
        .then(async response => {
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Credenciales incorrectas.");
            currentUser = result.user;

            loginSection.classList.add("hidden");
            userInfo.classList.remove("hidden");
            welcomeMsg.textContent = `Bienvenido, ${currentUser.name} (${currentUser.role.toUpperCase()})`;

            if (currentUser.role === "admin") {
                adminSection.classList.remove("hidden");
                renderAdmin();
            } else if (currentUser.role === "teacher") {
                teacherSection.classList.remove("hidden");
                renderTeacher();
            } else if (currentUser.role === "student") {
                studentSection.classList.remove("hidden");
                renderStudent();
            }
        })
        .catch(error => alert(error.message));
});

document.getElementById("btn-logout").addEventListener("click", () => {
    currentUser = null;
    adminSection.classList.add("hidden");
    teacherSection.classList.add("hidden");
    studentSection.classList.add("hidden");
    userInfo.classList.add("hidden");
    loginSection.classList.remove("hidden");
    document.getElementById("login-form").reset();
});

// 2. FUNCIONES DEL ADMINISTRADOR (CRUD ESTUDIANTES Y CURSOS)
function renderAdmin() {
    const studentCourses = document.getElementById("student-courses");
    studentCourses.innerHTML = courses.length
        ? courses.map(course => `
            <label>
                <input type="checkbox" name="student-course" value="${course.id}">
                ${course.name}
            </label>
        `).join("")
        : "<p>No hay materias disponibles.</p>";
    updateStudentCourseCheckboxes();

    const courseTeacherSelect = document.getElementById("course-teacher");
    const teachers = users.filter(u => u.role === "teacher");
    courseTeacherSelect.innerHTML = `
        <option value="" selected disabled>Selecciona un profesor</option>
        ${teachers.map(t => `<option value="${t.id}">${t.name}</option>`).join("")}
    `;

    const availableCourses = courses.filter(course =>
        !teachers.some(teacher => String(teacher.id) === String(course.teacherId))
    );
    const teacherCourseSelect = document.getElementById("teacher-course");
    teacherCourseSelect.innerHTML = `
        <option value="" selected>Sin asignar materia</option>
        ${availableCourses.map(course => `<option value="${course.id}">${course.name}</option>`).join("")}
    `;

    const teacherPasswordSelect = document.getElementById("admin-teacher-password-select");
    teacherPasswordSelect.innerHTML = `
        <option value="" selected disabled>Selecciona un profesor</option>
        ${teachers.map(t => `<option value="${t.id}">${t.name}</option>`).join("")}
    `;

    // Renderizar tabla de cursos
    const coursesTable = document.getElementById("courses-table");
    coursesTable.innerHTML = courses.map(c => {
        const teacher = users.find(u => String(u.id) === String(c.teacherId));
        return `
            <tr>
                <td>${c.name}</td>
                <td>${c.schedule}</td>
                <td>${teacher ? teacher.name : "Sin asignar"}</td>
                <td><button class="btn-danger" onclick="deleteCourse(${c.id})">Eliminar</button></td>
            </tr>
        `;
    }).join("");

    // Renderizar tabla de estudiantes
    const studentsTable = document.getElementById("students-table");
    const students = users.filter(u => u.role === "student");
    studentsTable.innerHTML = students.map(s => {
        const studentCourseIds = getStudentCourseIds(s);
        const studentCourseNames = studentCourseIds
            .map(courseId => courses.find(course => String(course.id) === String(courseId)))
            .filter(Boolean)
            .map(course => course.name);
        return `
            <tr>
                <td>${s.name}</td>
                <td>${s.cedula || "Sin registrar"}</td>
                <td>
                    ${studentCourseNames.length ? studentCourseNames.join(", ") : "Sin asignar"}
                    ${studentCourseIds.length < 2 ? '<br><span class="badge-fail">Pendiente: mínimo 2 materias</span>' : ""}
                </td>
                <td>
                    <button class="btn-edit" onclick="editStudent(${s.id})">Editar</button>
                    <button class="btn-danger" onclick="deleteStudent(${s.id})">Eliminar</button>
                </td>
            </tr>
        `;
    }).join("");

    const teachersTable = document.getElementById("teachers-table");
    teachersTable.innerHTML = teachers.map(t => {
        const assignedCourses = courses.filter(course =>
            String(course.teacherId) === String(t.id)
        );
        return `
            <tr>
                <td>${t.name}</td>
                <td>${t.cedula || t.username}</td>
                <td>
                    <div>${assignedCourses.length ? assignedCourses.map(course => course.name).join(", ") : "Sin asignar"}</div>
                    <select class="teacher-course-select" data-teacher-id="${t.id}">
                        <option value="" selected>Asignar o cambiar materia</option>
                        ${courses.map(course => {
                            const assignedTeacher = teachers.find(teacher =>
                                String(teacher.id) === String(course.teacherId)
                            );
                            const assignment = assignedTeacher
                                ? ` (Actualmente: ${assignedTeacher.name})`
                                : " (Sin asignar)";
                            return `<option value="${course.id}">${course.name}${assignment}</option>`;
                        }).join("")}
                    </select>
                </td>
                <td>
                    <button class="btn-edit" onclick="editTeacher(${t.id})">Editar</button>
                    <button class="btn-danger" onclick="deleteTeacher(${t.id})">Quitar</button>
                </td>
            </tr>
        `;
    }).join("");
}

function updateStudentCourseCheckboxes() {
    const checkboxes = [...document.querySelectorAll('input[name="student-course"]')];
    const selectedCount = checkboxes.filter(checkbox => checkbox.checked).length;
    checkboxes.forEach(checkbox => {
        checkbox.disabled = !checkbox.checked && selectedCount >= 4;
    });
}

document.getElementById("student-courses").addEventListener("change", updateStudentCourseCheckboxes);

document.getElementById("teachers-table").addEventListener("change", (e) => {
    const select = e.target;
    if (!select.classList.contains("teacher-course-select") || !select.value) return;

    const teacher = users.find(user =>
        user.role === "teacher" && String(user.id) === select.dataset.teacherId
    );
    const course = courses.find(item => String(item.id) === select.value);

    if (!teacher || !course) {
        alert("No se encontró el profesor o la materia seleccionada.");
        renderAdmin();
        return;
    }
    if (String(course.teacherId) === String(teacher.id)) {
        renderAdmin();
        return;
    }
    const conflicts = findScheduleConflicts(teacher.id, course);
    if (conflicts === null) {
        alert("El horario de la materia seleccionada no es válido.");
        renderAdmin();
        return;
    }
    if (conflicts.length) {
        const previousTeacher = users.find(user =>
            user.role === "teacher" && String(user.id) === String(course.teacherId)
        );
        const canSwapSingleCourse = conflicts.length === 1
            && previousTeacher
            && !hasScheduleConflict(previousTeacher.id, conflicts[0], [course.id]);

        if (!canSwapSingleCourse) {
            alert("No se puede asignar o intercambiar: el horario se cruza con varias materias o no es compatible.");
            renderAdmin();
            return;
        }

        conflicts[0].teacherId = previousTeacher.id;
    }

    course.teacherId = teacher.id;
    saveData();
    renderAdmin();
});

document.getElementById("student-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("student-id").value;
    const name = document.getElementById("student-name").value.trim();
    const cedula = document.getElementById("student-cedula").value.trim();
    const courseIds = [...document.querySelectorAll('input[name="student-course"]:checked')]
        .map(checkbox => Number(checkbox.value));

    if (!/^\d+$/.test(cedula)) {
        alert("La cédula debe contener solo números.");
        return;
    }
    if (users.some(u => u.username === cedula && String(u.id) !== id)) {
        alert("Ya existe un usuario con ese número de cédula.");
        return;
    }

    if (courseIds.length > 4) {
        alert("Un estudiante puede tener como máximo 4 materias.");
        return;
    }

    const existingStudent = id
        ? users.find(user => user.role === "student" && String(user.id) === id)
        : null;
    const previousCourseIds = existingStudent ? getStudentCourseIds(existingStudent) : [];
    const coursesChanged = !existingStudent
        || [...previousCourseIds].sort((a, b) => a - b).join(",")
            !== [...courseIds].sort((a, b) => a - b).join(",");
    if (coursesChanged && courseIds.length < 2) {
        alert("Al crear un estudiante o cambiar sus materias, asígnale entre 2 y 4.");
        return;
    }

    const previousData = snapshotData();
    if (id) {
        const index = users.findIndex(u => String(u.id) === id);
        if (index < 0) {
            alert("No se encontró el estudiante seleccionado.");
            return;
        }
        users[index].name = name;
        users[index].cedula = cedula;
        users[index].username = cedula;
        setStudentCourseIds(users[index], courseIds);
        const newPassword = document.getElementById("student-new-password").value.trim();
        if (newPassword) {
            users[index].password = hashPassword(newPassword);
        }
    } else {
        const newStudent = {
            id: Date.now(),
            username: cedula,
            cedula,
            password: hashPassword("1234"),
            role: "student",
            name,
            courseIds: [],
            grades: {},
            courseId: null,
            grade: 0
        };
        setStudentCourseIds(newStudent, courseIds);
        users.push(newStudent);
    }

    if (!await saveData()) {
        restoreData(previousData);
        renderAdmin();
        return;
    }
    resetStudentForm();
    renderAdmin();
});

window.editStudent = (id) => {
    const st = users.find(u => String(u.id) === String(id));
    if (!st) {
        alert("No se encontró el estudiante seleccionado.");
        return;
    }
    document.getElementById("student-id").value = st.id;
    document.getElementById("student-name").value = st.name;
    document.getElementById("student-cedula").value = st.cedula || (/^\d+$/.test(st.username) ? st.username : "");
    const selectedCourseIds = getStudentCourseIds(st).map(String);
    document.querySelectorAll('input[name="student-course"]').forEach(checkbox => {
        checkbox.checked = selectedCourseIds.includes(checkbox.value);
    });
    updateStudentCourseCheckboxes();
    document.getElementById("cancel-edit").classList.remove("hidden");
};

window.deleteStudent = (id) => {
    if (confirm("¿Seguro que deseas eliminar este estudiante?")) {
        users = users.filter(u => u.id !== id);
        saveData();
        renderAdmin();
    }
};

function resetStudentForm() {
    document.getElementById("student-form").reset();
    document.getElementById("student-id").value = "";
    document.getElementById("cancel-edit").classList.add("hidden");
}
document.getElementById("cancel-edit").addEventListener("click", resetStudentForm);

document.getElementById("teacher-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("teacher-id").value;
    const name = document.getElementById("teacher-name").value.trim();
    const cedula = document.getElementById("teacher-cedula").value.trim();
    const courseId = document.getElementById("teacher-course").value;
    const existingTeacher = users.find(user =>
        user.role === "teacher" && String(user.id) === id
    );

    if (!/^\d+$/.test(cedula)) {
        alert("La cédula debe contener solo números.");
        return;
    }
    if (users.some(user =>
        user.username === cedula && String(user.id) !== id
    )) {
        alert("Ya existe un usuario con ese número de cédula.");
        return;
    }

    if (existingTeacher) {
        const previousData = snapshotData();
        existingTeacher.name = name;
        if (/^\d+$/.test(cedula)) {
            existingTeacher.cedula = cedula;
            existingTeacher.username = cedula;
        }
        if (!await saveData()) {
            restoreData(previousData);
            renderAdmin();
            return;
        }
        resetTeacherForm();
        renderAdmin();
        return;
    }

    const assignedCourse = courseId
        ? courses.find(course => String(course.id) === courseId)
        : null;
    if (courseId && (!assignedCourse || users.some(user =>
        user.role === "teacher" && String(user.id) === String(assignedCourse.teacherId)
    ))) {
        alert("La materia seleccionada ya no está disponible. Actualiza la lista e inténtalo de nuevo.");
        renderAdmin();
        return;
    }

    const teacher = {
        id: Date.now(),
        username: cedula,
        cedula,
        password: hashPassword("1234"),
        role: "teacher",
        name
    };
    const previousData = snapshotData();
    users.push(teacher);
    if (assignedCourse) assignedCourse.teacherId = teacher.id;
    if (!await saveData()) {
        restoreData(previousData);
        renderAdmin();
        return;
    }
    resetTeacherForm();
    renderAdmin();
});

window.editTeacher = (id) => {
    const teacher = users.find(user =>
        user.role === "teacher" && String(user.id) === String(id)
    );
    if (!teacher) {
        alert("No se encontró el profesor seleccionado.");
        return;
    }

    document.getElementById("teacher-id").value = teacher.id;
    document.getElementById("teacher-name").value = teacher.name;
    document.getElementById("teacher-cedula").value = teacher.cedula
        || (/^\d+$/.test(teacher.username) ? teacher.username : "");
    document.getElementById("teacher-course").value = "";
    document.getElementById("teacher-course").disabled = true;
    document.getElementById("teacher-form-hint").textContent = "La materia asignada no cambia al editar los datos del profesor.";
    document.getElementById("save-teacher").textContent = "Guardar cambios";
    document.getElementById("cancel-teacher-edit").classList.remove("hidden");
    document.getElementById("teacher-name").focus();
};

function resetTeacherForm() {
    document.getElementById("teacher-form").reset();
    document.getElementById("teacher-id").value = "";
    document.getElementById("teacher-course").disabled = false;
    document.getElementById("teacher-form-hint").textContent = "La clave inicial del profesor será 1234.";
    document.getElementById("save-teacher").textContent = "Agregar Profesor";
    document.getElementById("cancel-teacher-edit").classList.add("hidden");
}

document.getElementById("cancel-teacher-edit").addEventListener("click", resetTeacherForm);

document.getElementById("admin-teacher-password-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const teacherId = document.getElementById("admin-teacher-password-select").value;
    const newPassword = document.getElementById("admin-teacher-new-password").value.trim();
    const teacher = users.find(user =>
        user.role === "teacher" && String(user.id) === teacherId
    );

    if (!teacher) {
        alert("Selecciona un profesor válido.");
        return;
    }
    if (!newPassword) {
        alert("La contraseña no puede estar vacía.");
        return;
    }

    teacher.password = hashPassword(newPassword);
    saveData();
    document.getElementById("admin-teacher-new-password").value = "";
    alert("Contraseña del profesor actualizada correctamente.");
});

window.deleteTeacher = (id) => {
    const teacher = users.find(u => u.id === id && u.role === "teacher");
    if (teacher && confirm(`¿Seguro que deseas quitar al profesor ${teacher.name}?`)) {
        courses.forEach(course => {
            if (String(course.teacherId) === String(id)) {
                course.teacherId = null;
            }
        });
        users = users.filter(u => u.id !== id);
        saveData();
        renderAdmin();
    }
};

document.getElementById("course-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("course-name").value.trim();
    const schedule = document.getElementById("course-schedule").value.trim();
    const teacherId = document.getElementById("course-teacher").value;

    if (!parseSchedule(schedule)) {
        alert("Formato de horario no válido. Indica los días y un rango de horas, por ejemplo: Lunes y Miércoles 08:00 - 10:00.");
        return;
    }

    if (hasScheduleConflict(teacherId, { schedule })) {
        alert("El profesor ya tiene una materia asignada en ese horario o no se pudo validar el horario existente.");
        return;
    }

    courses.push({ id: Date.now(), name, schedule, teacherId: Number(teacherId) });
    saveData();
    e.target.reset();
    renderAdmin();
});

window.deleteCourse = async (id) => {
    const courseId = String(id);
    const affectedStudents = users.filter(user =>
        user.role === "student"
        && getStudentCourseIds(user).some(assignedCourseId => String(assignedCourseId) === courseId)
    );
    if (affectedStudents.some(student => getStudentCourseIds(student).length <= 2)) {
        alert("No se puede eliminar: algún estudiante quedaría con menos de 2 materias. Reasigna sus materias primero.");
        return;
    }

    const previousData = snapshotData();
    affectedStudents.forEach(student => {
        const remainingCourseIds = getStudentCourseIds(student)
            .filter(assignedCourseId => String(assignedCourseId) !== courseId);
        const grades = getStudentGrades(student);
        delete grades[courseId];
        student.courseIds = remainingCourseIds;
        student.grades = grades;
        student.courseId = remainingCourseIds.length ? remainingCourseIds[0] : null;
        student.grade = student.courseId == null ? 0 : Number(grades[String(student.courseId)] || 0);
    });
    courses = courses.filter(course => String(course.id) !== courseId);
    if (!await saveData()) {
        restoreData(previousData);
        renderAdmin();
        return;
    }
    renderAdmin();
};

// 3. FUNCIONES DEL PROFESOR (CALIFICACIONES)
function getStudentsForTeacher(teacherId) {
    const assignedCourses = courses.filter(course =>
        String(course.teacherId) === String(teacherId)
    );
    return assignedCourses.flatMap(course =>
        users
            .filter(user => user.role === "student"
                && getStudentCourseIds(user).some(courseId => String(courseId) === String(course.id)))
            .map(student => ({ student, course }))
    );
}

function renderTeacherStudents(courseId) {
    const studentSelect = document.getElementById("grade-student");
    const gradeInput = document.getElementById("grade-value");
    const gradeButton = document.querySelector("#grade-form button[type='submit']");
    const students = users.filter(user => user.role === "student"
        && getStudentCourseIds(user).some(id => String(id) === String(courseId)));
    studentSelect.innerHTML = students.length
        ? `<option value="" selected disabled>Selecciona un estudiante</option>
            ${students.map(student => `<option value="${student.id}">${student.name} (Cédula: ${student.cedula || "Sin registrar"})</option>`).join("")}`
        : '<option value="" selected disabled>No hay estudiantes en esta materia</option>';
    studentSelect.disabled = students.length === 0;
    gradeInput.disabled = students.length === 0;
    gradeButton.disabled = students.length === 0;
}

function renderTeacher() {
    const teacherCourses = courses.filter(course =>
        String(course.teacherId) === String(currentUser.id)
    );
    const courseSelect = document.getElementById("grade-course");
    courseSelect.innerHTML = teacherCourses.length
        ? `<option value="" disabled>Selecciona una materia</option>
            ${teacherCourses.map(course => `<option value="${course.id}">${course.name}</option>`).join("")}`
        : '<option value="" selected disabled>No tienes materias asignadas</option>';
    courseSelect.disabled = teacherCourses.length === 0;
    if (teacherCourses.length) courseSelect.value = String(teacherCourses[0].id);
    renderTeacherStudents(courseSelect.value);

    const tbody = document.getElementById("teacher-grades-table");
    const enrollments = getStudentsForTeacher(currentUser.id);
    tbody.innerHTML = enrollments.length ? enrollments.map(({ student, course }) => {
        const grade = getStudentGrade(student, course.id);
        const status = grade >= 7 ? '<span class="badge-pass">Aprobado</span>' : '<span class="badge-fail">Reprobado</span>';
        return `
            <tr>
                <td>${student.name}</td>
                <td>${student.cedula || "Sin registrar"}</td>
                <td>${course.name}</td>
                <td><strong>${grade.toFixed(2)}</strong></td>
                <td>${status}</td>
            </tr>
        `;
    }).join("") : '<tr><td colspan="5">No hay alumnos inscritos en las materias asignadas.</td></tr>';
}

document.getElementById("grade-course").addEventListener("change", (e) => {
    renderTeacherStudents(e.target.value);
});

document.getElementById("grade-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const studentId = document.getElementById("grade-student").value;
    const courseId = document.getElementById("grade-course").value;
    const grade = Number(document.getElementById("grade-value").value);
    const course = courses.find(item =>
        String(item.id) === courseId && String(item.teacherId) === String(currentUser.id)
    );
    const student = users.find(user =>
        user.role === "student"
        && String(user.id) === studentId
        && getStudentCourseIds(user).some(id => String(id) === courseId)
    );

    if (!student || !course) {
        alert("Solo puedes calificar estudiantes inscritos en tus materias.");
        renderTeacher();
        return;
    }
    if (!Number.isFinite(grade) || grade < 0 || grade > 10) {
        alert("La calificación debe estar entre 0 y 10.");
        return;
    }

    const previousData = snapshotData();
    student.grades = getStudentGrades(student);
    student.grades[courseId] = grade;
    if (String(student.courseId) === courseId) student.grade = grade;
    if (!await saveData()) {
        restoreData(previousData);
        renderTeacher();
        return;
    }
    e.target.reset();
    renderTeacher();
    document.getElementById("grade-course").value = courseId;
    renderTeacherStudents(courseId);
    alert("Calificación actualizada correctamente.");
});

function setupPasswordChangeForm(formId, currentPasswordId, newPasswordId, confirmPasswordId, role) {
    document.getElementById(formId).addEventListener("submit", (e) => {
        e.preventDefault();
        const currentPassword = document.getElementById(currentPasswordId).value.trim();
        const newPassword = document.getElementById(newPasswordId).value.trim();
        const confirmPassword = document.getElementById(confirmPasswordId).value.trim();
        const account = users.find(u => u.id === currentUser.id && u.role === role);

        if (!account) {
            alert("No se encontró la cuenta.");
            return;
        }
        if (account.password !== hashPassword(currentPassword)) {
            alert("La contraseña actual es incorrecta.");
            return;
        }
        if (!newPassword) {
            alert("La nueva contraseña no puede estar vacía.");
            return;
        }
        if (newPassword !== confirmPassword) {
            alert("Las contraseñas nuevas no coinciden.");
            return;
        }

        account.password = hashPassword(newPassword);
        currentUser = account;
        saveData();
        e.target.reset();
        alert("Contraseña actualizada correctamente.");
    });
}

setupPasswordChangeForm(
    "student-password-form",
    "current-student-password",
    "new-student-password",
    "confirm-student-password",
    "student"
);
setupPasswordChangeForm(
    "teacher-password-form",
    "current-teacher-password",
    "new-teacher-password",
    "confirm-teacher-password",
    "teacher"
);

// 4. FUNCIONES DEL ESTUDIANTE (CONSULTA Y REPORTE)
function renderStudent() {
    const studentCourses = getStudentCourseIds(currentUser)
        .map(courseId => courses.find(course => String(course.id) === String(courseId)))
        .filter(Boolean);
    document.getElementById("rep-name").textContent = currentUser.name;
    document.getElementById("rep-course").textContent = studentCourses.length
        ? studentCourses.map(course => course.name).join(", ")
        : "Sin materias asignadas";
    document.getElementById("rep-schedule").textContent = studentCourses.length
        ? studentCourses.map(course => `${course.name}: ${course.schedule}`).join(" | ")
        : "N/A";

    document.getElementById("student-grades-table").innerHTML = studentCourses.length
        ? studentCourses.map(course => {
            const grade = getStudentGrade(currentUser, course.id);
            const status = grade >= 7
                ? '<span class="badge-pass">APROBADO</span>'
                : '<span class="badge-fail">REPROBADO</span>';
            return `
                <tr>
                    <td>${course.name}</td>
                    <td><strong>${grade.toFixed(2)} / 10.00</strong></td>
                    <td>${status}</td>
                </tr>
            `;
        }).join("")
        : '<tr><td colspan="3">Aún no tienes materias asignadas.</td></tr>';
}

loadSharedData();